import { HelplineInfo, HelplineLocator } from "@/ports/providers";

export class OverpassHelplineAdapter implements HelplineLocator {
  public readonly name = "overpass";
  private readonly endpoint: string;

  constructor(endpoint?: string) {
    this.endpoint =
      endpoint ??
      process.env.OVERPASS_ENDPOINT ??
      "https://overpass-api.de/api/interpreter";
  }

  async findNearby(input: {
    latitude: number;
    longitude: number;
    radiusMeters?: number;
  }): Promise<HelplineInfo[]> {
    const radius = input.radiusMeters ?? 3000;
    const query = `[out:json][timeout:8];(node["amenity"~"hospital|police|fire_station"](around:${radius},${input.latitude},${input.longitude}););out center 15;`;

    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`Overpass returned HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      elements?: Array<{
        lat?: number;
        lon?: number;
        tags?: Record<string, string>;
      }>;
    };

    const results: HelplineInfo[] = [];
    for (const el of data.elements ?? []) {
      const tags = el.tags ?? {};
      const amenity = tags.amenity;
      let type: HelplineInfo["type"] = "EMERGENCY";
      if (amenity === "hospital") type = "HOSPITAL";
      else if (amenity === "police") type = "POLICE";
      else if (amenity === "fire_station") type = "FIRE_STATION";

      results.push({
        name: tags.name ?? `Nearby ${type.toLowerCase()}`,
        type,
        phone: tags.phone ?? tags["contact:phone"],
        latitude: el.lat,
        longitude: el.lon,
      });
    }

    return results;
  }
}
