/** tipiX - TIme PIcture eXplorer
 *
 * Copyright (c) 2013 TIPIX <adalca@mit.edu>
 *
 * tipiX is licensed under the MIT License:
 * http://www.opensource.org/licenses/mit-license.php
 *
 * See LICENSE file for more information
 *
 * Author: Adrian V. Dalca, http://www.mit.edu/~adalca/
 */

/* global Display, FrameGrid, Loader */
/* exported Viewer */
"use strict";

/** Coordinate loading, selection and playback for the active dataset. */
class Viewer {
    index = null;
    timer = null;
    loader = null;
    grid = null;
    lockX = false;
    lockY = false;
    delay = 30;

    /** Attach controls that operate directly on the current frame. */
    constructor(iframe) {
        this.display = new Display(iframe);
        this.playButton = document.getElementById("play");
        this.status = document.getElementById("status");
        const canvas = this.display.canvas;

        canvas.addEventListener("mousemove", event => this.move(event));
        canvas.addEventListener("click", () => {
            if (iframe && !this.playButton.disabled) {
                this.togglePlay();
            }
        });
        this.playButton.addEventListener("click", () => this.togglePlay());
        document.getElementById("rotate").addEventListener("click", () => {
            this.display.turns = (this.display.turns + 1) % 4;
            this.display.draw();
        });
        document.getElementById("swap").addEventListener("click", () => this.swap());
    }

    /** Cancel the previous session before resetting any shared controls. */
    reset(dataset) {
        this.stop();
        this.loader?.cancel();
        this.loader = new Loader();
        this.grid = new FrameGrid(dataset);
        this.index = null;
        this.setLocks(false, false);
        this.display.turns = 0;
        this.display.labels(dataset.labels);
        this.display.show(null);
        this.display.resetMap(this.grid);

        const link = document.getElementById("open-dataset");
        link.hidden = !dataset.link;
        link.href = dataset.link || "";
        this.status.textContent = "";
        this.playButton.disabled = true;
        document.getElementById("swap").disabled = true;
        document.getElementById("mouse-position").textContent = "";
        document.getElementById("file-name").textContent = "";
        document.getElementById("loadPerc").textContent = "0%";
        document.getElementById("loadTime").textContent = "Loading…";
    }

    /** Update progress per source, counting a whole NIfTI volume as a single file. */
    async load(dataset, autoplay = false) {
        this.reset(dataset);
        const start = performance.now();
        const total = dataset.sources.length;
        let finished = 0;
        let failure = "";

        await this.loader.run(dataset, (index, file, message) => {
            try {
                this.grid.set(index, file);
            } catch (error) {
                message = error.message;
            }
            failure ||= message;
            finished++;
            this.updateFrame(index);

            const percent = Math.floor(100 * finished / total);
            const elapsed = Math.round(performance.now() - start);
            document.getElementById("loadPerc").textContent = percent + "%";
            document.getElementById("loadTime").textContent = elapsed + " ms";
            if (autoplay && !this.playButton.disabled) {
                autoplay = false;
                this.togglePlay();
            }
        });

        // A canceled loader may finish after the user has already opened another dataset.
        if (this.grid.dataset !== dataset) {
            return;
        }
        const missing = total - this.grid.loaded;
        document.getElementById("swap").disabled = missing > 0;
        if (missing) {
            const summary = missing + " of " + total + " files missing or unreadable.";
            this.status.textContent = summary + (failure ? " " + failure : "");
        }
    }

    /** Show the first usable frame, or refresh a selected frame that just finished. */
    updateFrame(index) {
        const grid = this.grid;
        const volume = grid.dataset.volume;
        const selected = this.index !== null && grid.fileIndex(this.index) === index;

        // A volume sets the height on first success. Preserve earlier failed columns.
        if (this.display.matrix.height !== grid.rows) {
            this.display.resetMap(grid);
            grid.files.forEach((_, i) => this.display.mark(grid, i, false, true));
        } else {
            this.display.mark(grid, index, false, volume);
        }

        if (selected || (this.index === null && grid.loaded)) {
            this.select(this.index ?? index);
        }
        this.playButton.disabled = volume || grid.rows > 1 || !grid.loaded;
    }

    /** Move only unlocked axes and ignore mouse input during playback. */
    move(event) {
        if (this.timer !== null || this.index === null) {
            return;
        }

        const index = this.display.indexAt(event, this.grid, this.index, this.lockX, this.lockY);
        if (index !== this.index) {
            this.select(index);
        }
    }

    /** Keep the filename, coordinates, map and image synchronized, even on missing cells. */
    select(index) {
        const grid = this.grid;
        if (this.index !== null) {
            this.display.mark(grid, this.index);
        }
        this.index = index;
        this.display.mark(grid, index, true);

        const x = index % grid.columns;
        const y = Math.floor(index / grid.columns);
        const position = grid.rows === 1 ? String(x) : "(" + x + ", " + y + ")";
        document.getElementById("mouse-position").textContent = position;
        document.getElementById("file-name").textContent = grid.name(index);
        const status = grid.status(index);
        const frame = status === "ready" ? grid.frame(index) : null;
        this.display.show(frame, status);
    }

    /** Lock the current indices, including before the first mouse movement. */
    setLocks(x, y) {
        this.lockX = x;
        this.lockY = y;
        document.getElementById("lockx").textContent = String(x);
        document.getElementById("locky").textContent = String(y);
    }

    /** Stop the sole playback timer before a reload or a change of axes. */
    stop() {
        clearInterval(this.timer);
        this.timer = null;
        this.playButton.textContent = "Play";
        document.getElementById("iframe-info").textContent = "Interactive (press x to lock)";
    }

    /** Advance through available frames in a one-dimensional series. */
    togglePlay() {
        if (this.timer !== null || this.playButton.disabled) {
            this.stop();
            return;
        }

        this.playButton.textContent = "Stop";
        document.getElementById("iframe-info").textContent = "Video";
        this.timer = setInterval(() => {
            const grid = this.grid;
            for (let step = 1; step <= grid.columns; step++) {
                const next = (this.index + step) % grid.columns;
                if (grid.status(next) === "ready") {
                    this.select(next);
                    break;
                }
            }
        }, this.delay);
    }

    /** Swap display axes only after validation and update all dependent controls. */
    swap() {
        const first = document.getElementById("swap1").valueAsNumber;
        const second = document.getElementById("swap2").valueAsNumber;

        try {
            this.grid.swap(first, second);
        } catch (error) {
            this.status.textContent = error.name === "SecurityError"
                ? "This host blocks pixel access. Use local files or enable CORS for axis swaps."
                : error.message;
            return;
        }

        this.stop();
        this.status.textContent = "";
        this.index = null;
        this.playButton.disabled = this.grid.rows > 1;
        this.setLocks(false, false);
        this.display.labels(["", ""]);
        this.display.resetMap(this.grid);
        this.select(0);
    }
}
