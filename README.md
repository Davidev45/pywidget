<div align="center">

# PyWidget

### Your code and its **real output**, in one picture. Free for every student.

Run Python in your browser, then export your code and its output as a crisp **animated GIF** or a
**print-quality PNG** for your reports. Nothing to install, nothing uploaded.

**[▶ Try it now](https://davidev45.github.io/pywidget/)** · **[What is it?](https://davidev45.github.io/pywidget/about.html)** · **[Add to Excel](#use-it-inside-excel)**

<img src="assets/demo-dark.gif" alt="PyWidget animation: code typing, Run pressed, real output appearing" width="860">

</div>

---

## Why

Every lab report goes the same way: run the code, screenshot the editor, screenshot the terminal, crop, paste…
then change one line and do it all again.

| The old way | With PyWidget |
|---|---|
| Two blurry screenshots per task | Code + real output in **one** sharp image |
| Redo every image when code changes | Press **Run**, export again, done |
| Tiny text once Word shrinks it | Rendered at up to **4×** resolution |
| Marker can't copy or run your code | Optional **live link** opens the runnable code |

## How it works

**1. Paste your code and press Run.** Real Python 3.12 runs in your browser. `input()` works like a terminal: you type straight into the output panel.

<img src="assets/widget-input.png" alt="Typing an answer to input() in the output panel" width="720">

**2. Export.** Choose dark or light theme, GIF quality (1× / 1.5× / 2×), PNG quality (2× / 3× / 4×) and animation speed.

<img src="assets/export-panel.png" alt="Export panel with quality options" width="720">

**3. Insert it into Word** (Insert → Pictures). On screen it animates. In a PDF or printout it shows its **first frame**,
which is the finished code and output, so your marker always sees the complete result.

<img src="assets/demo-light.png" alt="Light theme export on white" width="720">

## Features

- 🔒 **Private**: Python runs locally (Pyodide / WebAssembly). Your code is never uploaded.
- ⌨️ **Real input**: `input()` asks you in the output panel, even inside functions and loops.
- 📈 **Charts**: matplotlib, numpy, pandas and more load automatically on first import.
- ⚡ **Fast**: Python warms up while you type; **Stop** kills runaway loops instantly; floods of `print()` never freeze the page.
- 🖨️ **Print quality**: GIF up to 2×, PNG up to 4×, dark or light theme.
- 🔗 **Live links**: share a link with your code inside it.
- 📋 **Smart paste**: code copied from PyCharm / VS Code gets its indentation fixed automatically.

<img src="assets/demo-chart.gif" alt="Animated export with a matplotlib chart" width="720">

## Use it inside Excel

PyWidget also works as a free **Excel add-in**: a resizable code + output widget on your sheet, saved in the workbook.

1. Download [`manifest.xml`](manifest.xml).
2. **Excel on the web:** Home → Add-ins → More Add-ins → My Add-ins → **Upload My Add-in** → pick the file.
3. **Excel desktop (Windows):** put the file in a shared folder, add its `\\PC\folder` network path under
   *File → Options → Trust Center → Trusted Add-in Catalogs* (tick **Show in Menu**), restart Excel, then
   *Add-ins → More Add-ins → Shared Folder → PyWidget*.

> School accounts sometimes block custom add-ins. The [web version](https://davidev45.github.io/pywidget/) does everything without Excel.

## FAQ

**Is it free?** Yes, for every student. No account, no ads, no limits. Open source under the MIT licence.

**Can I use it in coursework?** PyWidget shows the real output of a real run. It never invents or edits results. Follow your module's
rules on presenting code; if unsure, ask your tutor whether an image of code + output is acceptable.

**What can't it run?** Things that need your actual computer: local files, network sockets, GUI windows. Everything else in
Python 3.12 + the Pyodide package set works.

**Other languages?** Python only for now. Open an issue and say which language you'd like next.

## Built with

[Pyodide](https://pyodide.org) (Python in WebAssembly, MPL-2.0) · [CodeMirror 5](https://codemirror.net/5/) (MIT) ·
[gifenc](https://github.com/mattdesl/gifenc) (MIT) · Office.js. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

<div align="center">

Made by a computer science student, for students · [@Davidev45](https://github.com/Davidev45)

⭐ If PyWidget saved you time, star the repo and share it with your course mates.

</div>
