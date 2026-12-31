import { type ReactNode } from "react";
import { compounds } from "./Car";
import "./about.css";

const bugDetails = encodeURIComponent(
  "Race, driver and lap or timestamp:\n\nWhat happened:\n\nWhat I expected:\n\nDevice and browser:\n",
);

function Reference({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function Credits() {
  return (
    <div className="aboutPanel">
      <h1>Credits</h1>
      <div className="creditGrid">
        <div className="contactCard">
          <h2>Contact &amp; feedback</h2>
          <p>
            I’m Naman Vasudev, a student and motorsport fan. I built LapRewind
            to follow any driver through a race. What would make your next
            replay better?
          </p>
          <div className="noticeLinks">
            <Reference href="https://github.com/Naman-Vasudev/LapRewind/issues/new">Send feedback</Reference>
            <Reference href={`https://github.com/Naman-Vasudev/LapRewind/issues/new?body=${bugDetails}`}>Report a bug</Reference>
            <Reference href="https://github.com/sponsors/Naman-Vasudev">Sponsor</Reference>
            <Reference href="https://www.linkedin.com/in/naman-vasudev/">LinkedIn</Reference>
            <Reference href="https://github.com/Naman-Vasudev/LapRewind">GitHub repository</Reference>
          </div>
        </div>
        <div>
          <h2>Inspiration</h2>
          <p>
            Thanks to <Reference href="https://tomshaw.dev">Tom Shaw</Reference>{" "}
            and the contributors to{" "}
            <Reference href="https://github.com/IAmTomShaw/f1-race-replay">
              F1 Race Replay
            </Reference>
            . Their 2D race viewer and tyre strategy tools helped inspire
            LapRewind.
          </p>
        </div>
        <div>
          <h2>Race data and tyres</h2>
          <p>
            Pit lanes are approximate. Shanghai pit geometry is adapted from{" "}
            <Reference href="https://www.openstreetmap.org/copyright">
              © OpenStreetMap contributors
            </Reference>{" "}under the{" "}
            <Reference href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</Reference>.
            Garage positions and colours are illustrative.
          </p>
          <p>
            <Reference href="https://openf1.org/docs/">OpenF1</Reference>{" "}
            provides the historical timing, positions, weather and race control
            messages. We use its{" "}
            <Reference href="https://openf1.org/docs/#stints">
              stint records
            </Reference>{" "}
            to show tyre compounds and age.
          </p>
          <ul className="compoundKey" aria-label="Tyre colours">
            {["Soft", "Medium", "Hard", "Intermediate", "Wet"].map(
              (name, i) => (
                <li key={name}>
                  <i
                    aria-hidden="true"
                    style={{ borderColor: compounds[i + 1] }}
                  />
                  {name}
                </li>
              ),
            )}
          </ul>
        </div>
        <div>
          <h2>Cars and sound</h2>
          <p>
            LapRewind’s car and tyres were modelled in{" "}
            <Reference href="https://www.blender.org/">Blender</Reference>. The
            wheel markings rotate with the car’s recorded speed.
          </p>
          <p>
            RawCommit’s{" "}
            <Reference href="https://github.com/rawcommit-dev/engine-sound-synth">
              Engine Sound Synth
            </Reference>{" "}
            inspired the procedural engine audio. Your browser generates the
            sound during playback.
          </p>
        </div>
        <div>
          <h2>Built for the browser</h2>
          <p>
            <Reference href="https://react.dev/">React</Reference> powers the
            interface.{" "}
            <Reference href="https://threejs.org/">Three.js</Reference> and{" "}
            <Reference href="https://r3f.docs.pmnd.rs/">
              React Three Fiber
            </Reference>{" "}
            render the race. The typeface is Titillium Web, from the Accademia
            di Belle Arti di Urbino and its visual design students.
          </p>
          <div className="noticeLinks">
            <Reference href="/licenses.txt">Software notices</Reference>
            <Reference href="/Titillium-Web-LICENSE.txt">
              Font licence
            </Reference>
          </div>
          <details>
            <summary>React Three Fiber licence</summary>
            <p>
              MIT License
              <br />
              Copyright (c) 2019-2025 Poimandres
            </p>
            <p>
              Permission is hereby granted, free of charge, to any person
              obtaining a copy of this software and associated documentation
              files (the "Software"), to deal in the Software without
              restriction, including without limitation the rights to use, copy,
              modify, merge, publish, distribute, sublicense, and/or sell copies
              of the Software, and to permit persons to whom the Software is
              furnished to do so, subject to the following conditions:
            </p>
            <p>
              The above copyright notice and this permission notice shall be
              included in all copies or substantial portions of the Software.
            </p>
            <p>
              THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
              EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
              MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
              NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
              HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
              WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
              OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
              DEALINGS IN THE SOFTWARE.
            </p>
          </details>
        </div>
      </div>
    </div>
  );
}


