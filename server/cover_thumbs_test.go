package server

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"
)

func TestSnapCoverWidth(t *testing.T) {
	cases := map[string]int{"": 0, "x": 0, "-5": 0, "50": 112, "112": 112, "113": 224, "800": 800, "5000": 0}
	for in, want := range cases {
		if got := snapCoverWidth(in); got != want {
			t.Errorf("snapCoverWidth(%q) = %d, want %d", in, got, want)
		}
	}
}

func TestMakeCoverThumb(t *testing.T) {
	src := image.NewRGBA(image.Rect(0, 0, 1600, 900))
	for y := 0; y < 900; y++ {
		for x := 0; x < 1600; x++ {
			src.Set(x, y, color.RGBA{uint8(x), uint8(y), uint8(x ^ y), 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, src); err != nil {
		t.Fatal(err)
	}

	out, ok := makeCoverThumb(buf.Bytes(), 112)
	if !ok {
		t.Fatal("expected a thumbnail")
	}
	img, format, err := image.Decode(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	if format != "jpeg" || img.Bounds().Dx() != 112 || img.Bounds().Dy() != 63 {
		t.Fatalf("got %s %v", format, img.Bounds())
	}
	if len(out) >= buf.Len() {
		t.Fatalf("thumbnail not much smaller: %d vs %d bytes", len(out), buf.Len())
	}

	if _, ok := makeCoverThumb(buf.Bytes(), 4000); ok {
		t.Fatal("should not upscale")
	}
	if _, ok := makeCoverThumb([]byte("not an image"), 112); ok {
		t.Fatal("should reject garbage")
	}
}

func TestCoverCacheEvicts(t *testing.T) {
	c := newCoverCache(800)
	for i := int64(1); i <= 10; i++ {
		c.put(coverCacheKey{id: i, w: 112}, "image/jpeg", make([]byte, 100))
	}
	if c.size > 800 {
		t.Fatalf("size %d over limit", c.size)
	}
	if _, ok := c.get(coverCacheKey{id: 1, w: 112}); ok {
		t.Fatal("oldest entry should be evicted")
	}
	if _, ok := c.get(coverCacheKey{id: 10, w: 112}); !ok {
		t.Fatal("newest entry should be cached")
	}
	c.deleteCover(10)
	if _, ok := c.get(coverCacheKey{id: 10, w: 112}); ok {
		t.Fatal("deleted cover should be gone")
	}
}
