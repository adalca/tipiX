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

/* exported Display */
"use strict";

/** Draw the selected frame and the loading map without changing the dataset. */
class Display {
    canvas = document.getElementById("mainDisplay");
    matrix = document.getElementById("loadingCanvas");
    slice = document.createElement("canvas");
    logo = new Image();
    turns = 0;

    /** Use the local logo until the first image is available. */
    constructor(iframe) {
        this.iframe = iframe;
        this.image = null;
        this.logo.onload = () => this.draw();
        this.logo.src = "images/logo.png";
        window.addEventListener("resize", () => this.draw());
    }

    /** Copy raw slices through one reusable canvas. Ordinary images need no conversion. */
    show(frame, status = "ready") {
        // Preserve the current aspect ratio over a hole so pointer mapping stays stable.
        this.status = status;
        if (status !== "ready") {
            document.getElementById("rotate").disabled = true;
            this.draw();
            return;
        }

        if (frame instanceof ImageData) {
            this.slice.width = frame.width;
            this.slice.height = frame.height;
            this.slice.getContext("2d").putImageData(frame, 0, 0);
            this.image = this.slice;
        } else {
            this.image = frame;
        }

        document.getElementById("rotate").disabled = !frame;
        this.draw();
    }

    /** Fit the rotated image inside the viewport or requested iframe bounds. */
    draw() {
        const image = this.image || this.logo;
        if (!image.width || !image.height) {
            return;
        }
        const turns = this.image ? this.turns : 0;
        const sideways = turns % 2 !== 0;
        const maxWidth = this.image ? 1200 : 600;
        const maxHeight = this.image ? 900 : 450;

        // Leave room for the navigation bar and axis labels on small displays.
        const margin = window.innerWidth < 800 ? 100 : 250;
        const availableWidth = Math.max(1, window.innerWidth - margin);
        const availableHeight = Math.max(1, window.innerHeight - margin);
        const width = this.iframe?.width ?? Math.min(maxWidth, availableWidth);
        const height = this.iframe?.height ?? Math.min(maxHeight, availableHeight);
        const aspect = sideways ? image.height / image.width : image.width / image.height;
        const w = Math.max(1, Math.round(Math.min(width, height * aspect)));
        const h = Math.max(1, Math.round(Math.min(height, width / aspect)));

        // Avoid reallocating the main canvas when stepping through like-sized frames.
        const canvas = this.canvas;
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        const context = canvas.getContext("2d");
        context.clearRect(0, 0, w, h);
        if (this.status && this.status !== "ready") {
            const text = this.status === "missing" ? "Frame unavailable" : "Loading frame…";
            context.font = "16px sans-serif";
            context.textAlign = "center";
            context.fillText(text, w / 2, h / 2);
            return;
        }

        context.save();
        context.translate(w / 2, h / 2);
        context.rotate(turns * Math.PI / 2);
        const drawWidth = sideways ? h : w;
        const drawHeight = sideways ? w : h;
        context.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
        context.restore();
    }

    /** Convert pointer coordinates in CSS pixels to a clamped row-major index. */
    indexAt(event, grid, current, lockX, lockY) {
        const bounds = this.canvas.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width;
        const y = (event.clientY - bounds.top) / bounds.height;

        const column = lockX ? current % grid.columns : Math.floor(x * grid.columns);
        const row = lockY ? Math.floor(current / grid.columns) : Math.floor(y * grid.rows);
        const clampedX = Math.max(0, Math.min(grid.columns - 1, column));
        const clampedY = Math.max(0, Math.min(grid.rows - 1, row));
        return clampedY * grid.columns + clampedX;
    }

    /** Reset the progress map after a load, the first volume, or an axis swap. */
    resetMap(grid) {
        this.matrix.width = grid.columns;
        this.matrix.height = grid.rows;
        const context = this.matrix.getContext("2d");
        context.fillStyle = grid.pixels ? "#008000" : "#aaa";
        context.fillRect(0, 0, grid.columns, grid.rows);
    }

    /** Color one frame or a whole volume column. Highlight the current cell. */
    mark(grid, index, selected = false, column = false) {
        const colors = {
            ready: selected ? "#00ff00" : "#008000",
            missing: selected ? "#ff0000" : "#800000",
            pending: selected ? "#eee" : "#aaa",
        };
        const context = this.matrix.getContext("2d");
        const x = index % grid.columns;
        const y = Math.floor(index / grid.columns);

        context.fillStyle = colors[grid.status(index)];
        context.fillRect(x, y, 1, column ? grid.rows : 1);
    }

    /** Render labels as plain text, including values supplied by shared links. */
    labels(values) {
        for (const [axis, value] of values.entries()) {
            const label = document.getElementById(axis === 0 ? "xlabel" : "ylabel");
            label.hidden = !value;
            label.querySelector("span").textContent = value;
        }
    }
}
