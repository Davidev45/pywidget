# Third-party notices

PyWidget bundles or loads the following components. Each keeps its own licence.

| Component | Where | Licence |
|---|---|---|
| [Pyodide](https://github.com/pyodide/pyodide) 0.26.4 | `vendor/pyodide/`, packages from the jsDelivr CDN | Mozilla Public License 2.0 |
| CPython standard library (inside Pyodide) | `vendor/pyodide/python_stdlib.zip` | Python Software Foundation License |
| [CodeMirror 5](https://github.com/codemirror/codemirror5) 5.65.16 | `vendor/cm/` | MIT |
| [gifenc](https://github.com/mattdesl/gifenc) 1.0.3 | `vendor/gifenc.esm.js` | MIT (see `vendor/gifenc-LICENSE.md`) |
| [Office.js](https://learn.microsoft.com/office/dev/add-ins/) | loaded from Microsoft's CDN | Microsoft (loaded, not bundled) |

Pyodide's files are distributed unmodified; the source is available at https://github.com/pyodide/pyodide.
Packages such as numpy and matplotlib are downloaded from the Pyodide distribution on first import and keep their own licences.
