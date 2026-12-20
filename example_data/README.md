# Example Data

Ready-to-import **`.zip` bundles (with crests)** and plain **`.json` files** (`schema_version: 1`) for populating the Air Cadet Displayboard via the Admin panel's per-element **Import** buttons.

## Recommended: `.zip` Bundles (With Crests)

Upload these directly in **Admin → Squadron → Map Locations → Import** (the dialog accepts both `.zip` bundles and `.json` files). Bundled PNG crests are automatically validated, deduplicated by content hash, saved into `uploads/` with thumbnails, and registered in the `images` table.

| File | Contents | Bundled Crests | Size |
| --- | --- | --- | --- |
| `all-map-locations-bundle.zip` | All **64** unique locations (31 Squadrons + 28 RAF Stations + 5 Training Centres) | **49** unique crests | ~508 KB |
| `uk-raf-stations-map-bundle.zip` | 28 active UK RAF Stations (`category: "RAF Station"`) | 25 station badges | ~278 KB |
| `cumbria-lancashire-wing-squadrons-map-bundle.zip` | 31 Cumbria & Lancashire Wing Squadrons (`category: "Squadron"`, `2459` set as home) | 22 squadron crests | ~209 KB |
| `local-training-locations-map-bundle.zip` | 7 local training locations (5 `Training Centre` + `RAF Spadeadam` & `RAF Woodvale`) | 4 crests (Wing HQ, NW RFCA, Spadeadam, Woodvale) | ~45 KB |

All source crests (optimized 192px transparent PNGs) are also stored under [`crests/`](crests/).

## Plain `.json` Files (Data Only, No Images)

| File | Element Type | Contents | Admin Import Location |
| --- | --- | --- | --- |
| `cumbria-lancashire-wing-staff-org-chart.json` | `org_charts` | 1 organisation chart (3 tiers, 26 Wing Staff roles) | **Admin → Squadron → Org Charts → Import** |
| `cumbria-lancashire-wing-squadrons-map.json` | `map_locations` | 31 Cumbria & Lancashire Wing Squadrons (`2459` marked as `is_home: 1`) | **Admin → Squadron → Map Locations → Import** |
| `uk-raf-stations-map.json` | `map_locations` | 28 active UK Royal Air Force stations | **Admin → Squadron → Map Locations → Import** |
| `local-training-locations-map.json` | `map_locations` | 7 local training locations (5 `Training Centre` + `RAF Spadeadam` & `RAF Woodvale`) | **Admin → Squadron → Map Locations → Import** |
| `all-map-locations-bundle.json` | `map_locations` | Combined bundle of all 64 unique map locations | **Admin → Squadron → Map Locations → Import** |

## Crest Coverage & Units With Fallback Badges

Where no verified public crest was available, `logo_url` is left empty so the map displays a clean text fallback badge (you can upload local crests later in Admin):

- **RAF Stations (25 / 28 have crests):** Missing `RAF Barkston Heath`, `RAF Mona`, and `RAF Weston-on-the-Green` (RLGs / drop zone without separate Wikipedia station badges).
- **Wing Squadrons (22 / 31 have crests):** Missing `92 (Chorley)`, `128 (Barrow-in-Furness)`, `1104 (Pendle)`, `1127 (Kendal)`, `1262 (Blackburn)`, `1301 (Fleetwood)`, `2192 (Appleby)`, `2199 (Workington)`, and `2454 (Blackpool)`.
- **Training Centres (2 / 5 non-RAF sites have crests):** `Inskip Cadet Centre` uses the **Cumbria & Lancashire Wing** crest and `Altcar Training Camp` uses the **NW RFCA** badge (`RAF Spadeadam` and `RAF Woodvale` reuse their official RAF station badges). Missing `Halton Training Camp`, `Weeton Barracks`, and `Warcop Training Camp`.

## Import Notes

- **Merge vs Replace:**
  - Use **Merge** when importing individual bundles/files alongside existing locations. Existing entries are matched case-insensitively by `name` (`LOWER(name)`), and identical images are automatically reused rather than duplicated.
  - Use **Replace** only to wipe existing records for that element type before importing (for example, loading `all-map-locations-bundle.zip` onto a fresh Displayboard).
- **Shared & Separate Locations:** `Halton Training Camp` (Lancaster, `LA2 6LW`) and `RAF Halton` (Buckinghamshire) are two separate locations. `RAF Spadeadam` and `RAF Woodvale` appear identically in both the UK RAF Stations and Local Training sets so merging in either order produces 64 unique pins without duplicates.
- **Creating Area Map Slides:** After importing, add separate **Area Map** slides on the Displayboard and use the dialog's one-click category buttons (`Squadron`, `RAF Station`, `Training Centre`). For a Local Training Area Map slide, click **Training Centres** and also tick **RAF Spadeadam** and **RAF Woodvale**.
- **Address Check:** `1035 (Accrington) Squadron` uses NW RFCA's official listing (`Mount Street, BB5 0PJ`), whereas another directory lists `Hippings Vale Community Centre, Oswaldtwistle (BB5 3LT)`. Edit in Admin if needed for your local records.
