import type { SavedSpot, SavedSpotInput } from "~/types";

/** Module-level so concurrent callers share one in-flight request. */
let spotsInflight: Promise<void> | null = null;

/** The signed-in user's saved meetup spots, shared across components. */
export function useSavedSpots() {
  const spots = useState<SavedSpot[]>("savedSpots", () => []);
  const loaded = useState("savedSpotsLoaded", () => false);
  const { api } = useApi();

  function sortSpots(list: SavedSpot[]) {
    return [...list].sort(
      (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id - b.id,
    );
  }

  function load(opts?: { force?: boolean }): Promise<void> {
    if (!opts?.force && loaded.value) return Promise.resolve();
    if (spotsInflight) return spotsInflight;
    spotsInflight = (async () => {
      try {
        spots.value = sortSpots(await api<SavedSpot[]>("/api/spots"));
        loaded.value = true;
      } finally {
        spotsInflight = null;
      }
    })();
    return spotsInflight;
  }

  async function create(input: SavedSpotInput): Promise<SavedSpot> {
    const spot = await api<SavedSpot>("/api/spots", {
      method: "POST",
      body: JSON.stringify(input),
    });
    spots.value = sortSpots([...spots.value, spot]);
    return spot;
  }

  async function update(id: number, input: SavedSpotInput): Promise<SavedSpot> {
    const spot = await api<SavedSpot>(`/api/spots/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
    spots.value = sortSpots(spots.value.map((s) => (s.id === id ? spot : s)));
    return spot;
  }

  async function remove(id: number): Promise<void> {
    await api<void>(`/api/spots/${id}`, { method: "DELETE" });
    spots.value = spots.value.filter((s) => s.id !== id);
  }

  return { spots, loaded, load, create, update, remove };
}
