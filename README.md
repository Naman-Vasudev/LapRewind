# LapRewind

[Try LapRewind](https://laprewind.pages.dev/) · [Sponsor the project](https://github.com/sponsors/Naman-Vasudev) · [Report an issue](https://github.com/Naman-Vasudev/LapRewind/issues)

I built LapRewind to watch a race from one driver's perspective, rewind an overtake and switch to the other car. The viewer reconstructs completed races in 3D from historical telemetry. Positions, intervals and pit paths are approximate.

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
