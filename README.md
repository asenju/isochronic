# Isochronic

[![Tests](https://github.com/asenju/isochronic/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/asenju/isochronic/actions/workflows/tests.yml)

How far can you get from Grand Central in 45 minutes? Pick a landmark in Greater New York or the San Francisco Bay Area and see how far you can travel by car, transit, bike or on foot. Drag the time slider to see which neighborhoods come within reach.

**[Open the live map](https://asenju.github.io/isochronic/)**

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/preview.png">
  <img src="docs/demo.gif" alt="Dragging the slider from 25 to 60 minutes expands the area reachable by transit from Grand Central.">
</picture>

## Run locally

[Download the map and data](https://github.com/asenju/isochronic/releases/latest/download/isochronic.zip) and extract the ZIP, or clone this repository. Open a terminal in the folder containing `index.html`. Start a local server with Python 3.

```sh
python3 -m http.server 8847 --bind 127.0.0.1
```

Open [the atlas](http://127.0.0.1:8847/) or start with [45 minutes by transit from Grand Central](http://127.0.0.1:8847/#reg=nyc&dir=from&m=transit&r=1&t=45&a=0). The browser calculates routes from the bundled data. No API key or package installation is required.

## Explore the map

- Choose a landmark or click on land to move the pin. Drag to pan and scroll or pinch to zoom.
- Adjust **Within** to watch the boundary move. Hover over the map to see the estimated trip and its individual legs.
- On a phone, the destination, travel mode and time slider stay at the bottom of the screen. Tap **More** for everything else. Tap the map to see the trip from that point, then tap **Set pin here** to move the pin.
- Press **1** for driving, **2** for transit, **3** for biking or **4** for walking. Press **R** to switch between midday and rush hour for driving or transit.
- Select a nearby place to center the map on it. When the map has keyboard focus, use the arrow keys to pan, **+** and **−** to zoom and **Enter** to place the pin at the center.

## Try a Bay Area trip

Open [the Embarcadero example](http://127.0.0.1:8847/#reg=bayarea&m=drive&r=0&dir=to&t=60&a=0). The line shows how far you could drive in an hour at midday. Switch to **Rush hour** to see how the boundary changes.

![Bay Area travel times for a midday drive to the Embarcadero](docs/bay-area.png)

## Sharing a map

The app calculates routes in your browser. The part of the link after `#` records the region, travel settings and pin. If you drop a custom pin, anyone who receives the link can read its coordinates. To share a general area, choose a nearby landmark from the destination list first. That replaces the coordinates with a landmark number.

## How it works

The browser builds a graph on a grid of roughly 400-meter cells. It connects the grid to highways, train stations, ferry terminals and selected bridge crossings. One run of [Dijkstra’s algorithm](src/dijkstra.js) computes travel times across the region. [Marching squares](src/contour.js) converts those times into contour lines on the canvas.

Use the estimates to compare neighborhoods. The model treats both directions alike and approximates local streets and hills. It estimates waits from published schedules and uses typical traffic by corridor. It omits buses, cable cars, NJ Transit rail, and light rail and streetcars other than Muni Metro. The data is a 2026 snapshot, so check current schedules and routes before you travel.

## Accuracy

These medians compare the map with two road-routing engines for the same trips:

| Times on the map | Compared with | Trips | Median error |
| --- | --- | --- | --- |
| Bay Area driving at midday | [OSRM](https://project-osrm.org/) | 38 | 5.1% |
| New York driving at midday | OSRM | 26 | 5.6% |
| Bay Area cycling | [Valhalla](https://valhalla.github.io/valhalla/) | 8 | 11.9% |

Half of the trips in each row were closer than the median and half were further off. The largest error was 33%, for a drive from the Outer Sunset to the Embarcadero that takes 25 minutes on the map and 19 in OSRM.

Both engines calculate times from OpenStreetMap roads without traffic. They are other estimates, not trips someone timed. OSRM comparisons also informed the speeds in the model, so this is not an independent test.

Rush-hour driving times are estimates that have not been checked. Transit, walking and New York cycling times have not been compared with an outside source either.

With Node.js 20 or newer, run `node scripts/check-accuracy.mjs` to see every trip.

## Data and credits

| Layer | Source |
| --- | --- |
| Highways | Road data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The derived road networks in `drivenet.json` and `freeways_render.json` are available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). |
| Land and water | MTC/ABAG shoreline boundaries and the U.S. Census Bureau’s 2023 cartographic boundaries and TIGER/Line area water data. |
| Bay Area transit | BART, Caltrain, SMART, San Francisco Bay Ferry and Golden Gate Ferry from June 2026, and Muni Metro from December 2026. The [snapshot](data/bayarea/transit.json) includes feed URLs, service dates and the City and County of San Francisco’s notice for the Muni data. |
| New York transit | MTA subway, Long Island Rail Road, Metro-North, PATH, NYC Ferry and Staten Island Ferry. The [July 2026 snapshot](data/nyc/transit.json) includes feed URLs and service dates. |
| Traffic | OSRM route comparisons and reports from INRIX, TomTom, Caltrans, MTC and CTDOT informed the traffic model. See the rush-hour multipliers for the [Bay Area](data/bayarea/rush.json) and [New York](data/nyc/rush.json). |
| Accuracy check | Driving times from OSRM for the [Bay Area](data/bayarea/reference_times.json) and [New York](data/nyc/reference_times.json), and Bay Area cycling times from Valhalla. |

## Tests

With Node.js 20 or newer, run `node --test tests/*.test.js` to check landmarks, routes, travel modes, trip rows, contours and the accuracy figures above in both regions.

## License

The code uses the [MIT License](LICENSE). The map and transit data in `data/` keep their sources’ own terms, listed under [Data and credits](#data-and-credits).
