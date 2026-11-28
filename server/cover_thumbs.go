package server

import (
	"bytes"
	"container/list"
	"image"
	"image/jpeg"
	"strconv"
	"sync"

	// Register decoders for the formats people upload as covers.
	_ "image/gif"
	_ "image/png"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

// coverThumbWidths are the widths a client may ask for with ?w=. Requests snap up to the
// next allowed width so the cache only ever holds a few sizes per cover.
var coverThumbWidths = []int{112, 224, 400, 800}

// snapCoverWidth maps a requested width to an allowed one. 0 means the original.
func snapCoverWidth(raw string) int {
	if raw == "" {
		return 0
	}
	w, err := strconv.Atoi(raw)
	if err != nil || w <= 0 {
		return 0
	}
	for _, allowed := range coverThumbWidths {
		if w <= allowed {
			return allowed
		}
	}
	return 0
}

// makeCoverThumb scales an image down to width w (keeping aspect ratio) and encodes it as JPEG.
// ok is false when the image can't be decoded or is already no wider than w.
func makeCoverThumb(data []byte, w int) (out []byte, ok bool) {
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, false
	}
	b := src.Bounds()
	if b.Dx() <= w {
		return nil, false
	}
	h := b.Dy() * w / b.Dx()
	if h < 1 {
		h = 1
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.CatmullRom.Scale(dst, dst.Bounds(), src, b, draw.Src, nil)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, dst, &jpeg.Options{Quality: 80}); err != nil {
		return nil, false
	}
	return buf.Bytes(), true
}

type coverCacheKey struct {
	id int64
	w  int
}

type coverCacheEntry struct {
	key         coverCacheKey
	contentType string
	data        []byte
}

// coverCache is a small byte-bounded LRU for cover images (originals and thumbnails), so list
// pages don't pull covers out of Postgres and re-decode them on every view.
type coverCache struct {
	mu       sync.Mutex
	maxBytes int
	size     int
	ll       *list.List
	items    map[coverCacheKey]*list.Element
}

func newCoverCache(maxBytes int) *coverCache {
	return &coverCache{
		maxBytes: maxBytes,
		ll:       list.New(),
		items:    make(map[coverCacheKey]*list.Element),
	}
}

func (c *coverCache) get(k coverCacheKey) (coverCacheEntry, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	el, ok := c.items[k]
	if !ok {
		return coverCacheEntry{}, false
	}
	c.ll.MoveToFront(el)
	return *el.Value.(*coverCacheEntry), true
}

func (c *coverCache) put(k coverCacheKey, contentType string, data []byte) {
	if len(data) > c.maxBytes/8 {
		return // don't let one huge original evict everything
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if el, ok := c.items[k]; ok {
		c.size -= len(el.Value.(*coverCacheEntry).data)
		c.ll.Remove(el)
		delete(c.items, k)
	}
	el := c.ll.PushFront(&coverCacheEntry{key: k, contentType: contentType, data: data})
	c.items[k] = el
	c.size += len(data)
	for c.size > c.maxBytes {
		last := c.ll.Back()
		if last == nil {
			break
		}
		e := last.Value.(*coverCacheEntry)
		c.size -= len(e.data)
		c.ll.Remove(last)
		delete(c.items, e.key)
	}
}

func (c *coverCache) deleteCover(id int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for k, el := range c.items {
		if k.id != id {
			continue
		}
		c.size -= len(el.Value.(*coverCacheEntry).data)
		c.ll.Remove(el)
		delete(c.items, k)
	}
}
