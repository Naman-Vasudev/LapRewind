# LapRewind

[**Open LapRewind**](https://laprewind.pages.dev/) · [Replay the lap 57 battle](https://laprewind.pages.dev/?race=2026_23&driver=VER&t=5131) · [Contribute](CONTRIBUTING.md) · [Sponsor](https://github.com/sponsors/Naman-Vasudev)

LapRewind reconstructs completed Grands Prix in an interactive 3D viewer. Follow a driver down the straight, rewind five seconds and watch the same pass from trackside.

[![Two cars racing side by side at Abu Dhabi in Trackside view](docs/trackside.jpg)](https://laprewind.pages.dev/?race=2026_23&driver=VER&t=5131)

## Explore a replay

| Feature | What you can do |
| --- | --- |
| Race library | Start a prepared race instantly or request an available historical race from the on-demand archive. |
| Camera controls | Switch between Orbit, Chase, Close Chase, T-Cam and Trackside. |
| Driver telemetry | Select a driver to follow speed, gear, RPM, throttle, braking, DRS and tyre information. |
| Timeline | Jump to an event, compare drivers, revisit battles or change playback speed to 1×, 2× or 4×. |
| Race context | Follow race control messages, flags, weather, pit stops and text commentary. |
| Sound | Hear a procedural V6 engine driven by the selected car’s telemetry. |
| Results | Review the classification and changes to driver and constructor standings when supplied. |

**Try it:** Open the [Abu Dhabi replay](https://laprewind.pages.dev/?race=2026_23&driver=VER&t=5131), press **C** to change cameras and **Space** to play. Use **←** or **→** to move five seconds at a time. Press **?** for help.

| Race library | Chase camera |
| --- | --- |
| ![Instant replay library and season filter](docs/library.jpg) | ![Verstappen following Piastri in Chase Cam](docs/chase.jpg) |
| **Orbit view** | **Pit lane** |
| ![Circuit overview and leaderboard](docs/orbit.jpg) | ![Pit lane and driver telemetry during a stop](docs/pit.jpg) |

The viewer uses historical telemetry. Car positions, gaps and pit paths are estimates. Audio and commentary are generated. The hosted library can differ from a fresh local install.

## Run a replay locally

Use Node.js 22.19 or newer and Python 3.11 or 3.12. From the repository root, run the following in PowerShell.

```powershell
cd frontend
npm ci
npm run build
cd ../backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe build_chunks.py --demo
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8018
```

Open [the local demo](http://127.0.0.1:8018/?race=demo). On Linux or macOS use `.venv/bin/python` for the virtual environment. The demo uses generated data. For a completed race, choose a year and round in the launcher. Imports depend on provider availability and rate limits.

## Inside the viewer

- **frontend** contains the React and Three.js viewer. Scrubbing loads the surrounding telemetry chunks. A cubic spline smooths motion between samples. The Web Audio processor follows the selected driver's RPM, gear and throttle.
- **backend** contains the FastAPI server, importers and replay builder. Keep the import server local. Race downloads, caches and prepared archives are excluded from Git.
- **art/build_car.py** generates the car model in Blender. The compact GLB is included so you can run the viewer without Blender.
- **hosting** contains an optional community voting worker and its SQL schema. The local demo runs independently of Cloudflare. The production race library and account configuration are excluded.

## Testing

Run `npm test` in frontend, `python -m unittest discover` in backend with the virtual environment active, and `node hosting/test.mjs` from the repository root. For an issue, include your browser, race, driver and replay timestamp.

## Credits and data

[Tom Shaw’s race replay project](https://github.com/IAmTomShaw/f1-race-replay) inspired the viewer. [OpenF1](https://openf1.org/) and [FastF1](https://github.com/theOehrly/Fast-F1) provide paths to historical race data. [Engine Sound Synth](https://github.com/rawcommit-dev/engine-sound-synth) inspired the procedural audio.

Shanghai pit geometry uses OpenStreetMap ways 107371147 and 107371138, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See the [software notices](frontend/public/licenses.txt) and [Titillium Web licence](frontend/public/Titillium-Web-LICENSE.txt). Third-party materials retain their own terms. This repository grants no rights to provider data or third-party marks.

LapRewind is an independent fan project, unaffiliated with Formula 1, the FIA, teams or drivers.

## Contribute

Start with the [contribution guide](CONTRIBUTING.md), [report a bug](https://github.com/Naman-Vasudev/LapRewind/issues/new/choose) or suggest a feature. For sensitive reports, see [Security](SECURITY.md).

## Licence

Copyright © 2026 Naman Vasudev. Original LapRewind source code is available under the [GNU Affero General Public License version 3 only](LICENSE) (`AGPL-3.0-only`). If you modify the program and make it available over a network, offer its users the corresponding source as described in section 13. Third-party software, data and fonts retain their respective terms. This licence grants no trademark rights or official endorsement.
