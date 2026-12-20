# Example Data

Ready-to-import JSON files (`schema_version: 1`) for populating the Air Cadet Displayboard via the Admin panel's per-element **Import** buttons.

## Files

| File | Element Type | Contents | Admin Import Location |
| --- | --- | --- | --- |
| `cumbria-lancashire-wing-staff-org-chart.json` | `org_charts` | 1 organisation chart (3 tiers, 26 Wing Staff roles) | **Admin → Squadron → Org Charts → Import** |
| `cumbria-lancashire-wing-squadrons-map.json` | `map_locations` | 31 Cumbria & Lancashire Wing Squadrons (`category: "Squadron"`, `2459 (Poulton-le-Fylde) Squadron` marked as `is_home: 1`) | **Admin → Squadron → Map Locations → Import** |
| `uk-raf-stations-map.json` | `map_locations` | 28 active UK Royal Air Force stations (`category: "RAF Station"`) | **Admin → Squadron → Map Locations → Import** |
| `local-training-locations-map.json` | `map_locations` | 6 local training centres (`category: "Training Centre"`: Halton Training Camp, Inskip Cadet Centre, Weeton Barracks, Warcop Training Camp, Spadeadam Training Area, Altcar Training Camp) | **Admin → Squadron → Map Locations → Import** |
| `all-map-locations-bundle.json` | `map_locations` | Combined bundle of all 65 map locations (31 Squadrons + 28 RAF Stations + 6 Training Centres) | **Admin → Squadron → Map Locations → Import** |

## Import Notes

- **Merge vs Replace:**
  - Use **Merge** when importing the individual map JSON files one by one or adding them alongside your existing locations. Existing entries are matched case-insensitively by `name` (`LOWER(name)`).
  - Use **Replace** only if you want to wipe existing records for that element type and replace them with the file contents (for example, loading `all-map-locations-bundle.json` onto a fresh Displayboard).
- **Distinct Names for Shared Place Names:** `Halton Training Camp` (Lancaster, `LA2 6LW`) and `Spadeadam Training Area` are named distinctly from `RAF Halton` (Buckinghamshire) and `RAF Spadeadam` so merging all three map files never overwrites one entry with another.
- **Creating Area Map Slides:** After importing, add separate **Area Map** slides on the Displayboard and use the dialog's one-click category buttons (`Squadron`, `RAF Station`, `Training Centre`) to select each pin set.
- **Address Check:** `1035 (Accrington) Squadron` uses NW RFCA's official listing (`Mount Street, BB5 0PJ`), whereas another directory lists `Hippings Vale Community Centre, Oswaldtwistle (BB5 3LT)`. Edit in Admin if needed for your local records.
