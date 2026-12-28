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

/* global Volume */
/* exported FrameGrid */
"use strict";

/** Address images, volume slices and swapped views by the same zero-based grid index. */
class FrameGrid {
    /** Store each decoded file once, even when it contributes many slices. */
    constructor(dataset) {
        this.dataset = dataset;
        this.columns = dataset.columns;
        this.rows = dataset.rows;
        this.files = new Array(dataset.sources.length);
        this.loaded = 0;
        this.pixels = null;
    }

    /** Let the first readable volume establish the slice count for all columns. */
    set(index, file) {
        if (file && this.dataset.volume) {
            if (this.loaded && this.rows !== file.depth) {
                this.files[index] = null;
                throw new Error("All volumes must have the same slice count.");
            }
            this.rows = file.depth;
        }

        this.files[index] = file;
        if (file) {
            this.loaded++;
        }
    }

    /** Map an on-screen cell to its source file before any axis swaps. */
    fileIndex(index) {
        return this.dataset.volume ? index % this.columns : index;
    }

    /** Distinguish a pending request from a missing frame. */
    status(index) {
        if (this.pixels) {
            return "ready";
        }
        const file = this.files[this.fileIndex(index)];
        if (file === undefined) {
            return "pending";
        }
        return file ? "ready" : "missing";
    }

    /** Show a local name or web path without exposing query parameters. */
    name(index) {
        if (this.pixels) {
            return "Swapped view";
        }
        const source = this.dataset.sources[this.fileIndex(index)];
        if (typeof source === "string") {
            return source.split(/[?#]/)[0].split("/").pop();
        }
        return source?.name || "Missing frame";
    }

    /** Return a decoded image or just the requested slice as ImageData. */
    frame(index) {
        const row = Math.floor(index / this.columns);
        const column = index % this.columns;
        if (!this.pixels) {
            const file = this.files[this.fileIndex(index)];
            return this.dataset.volume ? Volume.slice(file, row) : file;
        }

        // Slice the packed [row, column, height, width] array with the current strides.
        const [rowStep, columnStep, yStep, xStep] = this.strides;
        const image = new ImageData(this.width, this.height);
        const output = new Uint32Array(image.data.buffer);
        const start = row * rowStep + column * columnStep;
        let target = 0;
        for (let y = 0; y < this.height; y++) {
            let source = start + y * yStep;
            for (let x = 0; x < this.width; x++, source += xStep) {
                output[target++] = this.pixels[source];
            }
        }
        return image;
    }

    /** Pack RGBA once for swapping. Keep the current view intact if any read fails. */
    pack() {
        if (this.loaded !== this.files.length) {
            throw new Error("Axis swaps require a complete grid.");
        }
        const { width, height } = this.files[0];
        if (this.files.some(file => file.width !== width || file.height !== height)) {
            throw new Error("Axis swaps require images of the same size.");
        }

        const plane = width * height;
        const count = this.rows * this.columns;
        const pixels = new Uint32Array(count * plane);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        for (let index = 0; index < count; index++) {
            let frame = this.frame(index);
            if (!(frame instanceof ImageData)) {
                context.clearRect(0, 0, width, height);
                context.drawImage(frame, 0, 0);
                frame = context.getImageData(0, 0, width, height);
            }
            const rgba = new Uint32Array(frame.data.buffer);
            pixels.set(rgba, index * plane);
        }

        this.width = width;
        this.height = height;
        this.strides = [this.columns * plane, plane, width, 1];
        this.pixels = pixels;
        this.files = [];
    }

    /** Swap two of the four display axes without transposing the backing pixel buffer. */
    swap(first, second) {
        const valid = [0, 1, 2, 3];
        if (!valid.includes(first) || !valid.includes(second) || first === second) {
            throw new Error("Choose two different axes from 0 to 3.");
        }
        if (!this.pixels) {
            this.pack();
        }

        const shape = [this.rows, this.columns, this.height, this.width];
        const strides = this.strides;
        [shape[first], shape[second]] = [shape[second], shape[first]];
        [strides[first], strides[second]] = [strides[second], strides[first]];
        [this.rows, this.columns, this.height, this.width] = shape;
    }
}
