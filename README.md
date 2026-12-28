# tipiX

tipiX is a time picture explorer. Move the pointer across images taken over time, compare rows
and columns of a photo grid, or scroll through slices of several NIfTI volumes.

## Run locally

Open [index.html](index.html) in a modern browser. No build or installation is required.
Local files stay in the browser. The Examples panel loads thumbnails and datasets from MIT.
Some frames in the Boston example are missing on the server.

For larger volumes, serve the directory over HTTP to enable background workers.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [the local viewer](http://127.0.0.1:8000/). When opened directly as a file, the viewer
decodes NIfTI on the main thread.

## Load and explore

- Choose **Load** or drop files into the box under **About**. Select a single JPEG, PNG,
  `.nii` or `.nii.gz` file, or a numbered set with a common filename pattern.
- For a sequence, use names like `frame_001.png` and `frame_002.png`. For a grid,
  `frame_2_3.png` is row 2, column 3. Local numbering may start anywhere.
- Web templates start at 1. Use `%d`, `%03d` for zero padding, or `$` for each coordinate.
  A grid uses the row first. A single file needs no placeholder.
- Move horizontally to select a column and vertically to select a row. **X** and **Y**
  lock each axis. **Esc** releases both. **C** toggles About and **I** opens the controls.
- The information panel shows zero-based coordinates. Green cells are ready, gray cells
  are pending and red cells are missing. Progress counts both successes and failures.
- Play steps through available frames in a sequence. Rotate turns the image clockwise.
  Swap exchanges two axes of a complete, equal-sized grid. Axes 0, 1, 2 and 3 correspond
  to grid row, grid column, image height and image width.

## Web links and embedding

Append a query to the viewer URL, for example
`?path=images/frame_$_$.png&nDims=2&yBins=4&xBins=5&xlabel=Day&ylabel=Hour`.
Encode the path as one query value if it includes its own parameters.

Use `iframe=640x480` for an embedded view, `quiet=true` to hide information controls,
or `debug=true` to open them. For sequences, `play=true` starts playback at 30 ms per
frame. A positive integer such as `play=100` sets the interval in milliseconds.

## Display assumptions and limits

- Each NIfTI file supplies one column. The viewer reverses rows and slice order as in
  the original tipiX. It displays voxel indices without anatomical reorientation or
  correction for voxel spacing. Files must have the same slice count.
- Scalar intensities use the header scale and intercept, then map to display bytes per volume.
  The lower endpoint is zero or the lowest finite value, whichever is smaller. The upper
  endpoint is the largest finite value. The viewer also accepts RGB24 and three planar
  channels. Split time series into separate files before loading.
- The file grid is limited to 100,000 positions, including gaps. Decoded files are held in
  memory. The first axis swap packs four bytes per pixel across the entire grid. Later swaps
  change the indexing and render only the selected slice.
- Cross-origin web volumes require CORS. Cross-origin images can display without it, but
  reading pixels for swaps requires `crossOrigin=true` and permission from the image server.

## Development

For linting and regression tests, use Node.js 24, npm and Chrome. Set `CHROME_PATH` if the
browser is installed somewhere other than `/usr/bin/google-chrome`.

```sh
npm ci
npm run lint
npm test
```

The tests generate small images and NIfTI volumes and intercept web requests locally.
Run `npm run bundle-reader` to regenerate the checked-in reader from the locked dependencies.
Keep the [NIfTI-Reader-JS](https://github.com/rii-mango/NIFTI-Reader-JS) and
[fflate](https://github.com/101arrowz/fflate) license notices in `ext-js/` with the bundle.

Maintained by [Adrian Dalca](https://adalca.github.io/). Released under the [MIT License](LICENSE).
