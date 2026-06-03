const RETRO_DITHER_PALETTE = [
  [20, 20, 20],
  [255, 248, 235],
  [75, 127, 228],
  [232, 90, 79],
  [245, 211, 93],
  [151, 232, 197],
  [244, 189, 201],
  [132, 145, 171]
];

document.addEventListener("DOMContentLoaded", () => {
  window.requestAnimationFrame(() => {
    initRetroDitherViewers();
    initCaseFileAccordions();
  });
});

function initRetroDitherViewers() {
  const viewers = document.querySelectorAll("[data-dither-root]");

  for (const viewer of viewers) {
    bindDitherViewer(viewer);
  }
}

function bindDitherViewer(viewer) {
  const sourceImage = viewer.querySelector("[data-dither-image]");
  const outputCanvas = viewer.querySelector("[data-dither-canvas]");
  const stage = viewer.querySelector("[data-dither-stage]");

  if (!sourceImage || !outputCanvas || !stage) {
    return;
  }

  const render = async () => {
    const source = getImageSource(sourceImage);

    if (!source) {
      clearCanvas(outputCanvas);
      stage.dataset.state = "empty";
      return;
    }

    try {
      const decodedImage = await loadDecodedImage(source);
      await renderDitheredImage({
        image: decodedImage,
        canvas: outputCanvas,
        palette: RETRO_DITHER_PALETTE,
        algorithm: viewer.dataset.ditherMode || "atkinson",
        pixelSize: Number(viewer.dataset.pixelSize || 2),
        maxWidth: Number(viewer.dataset.maxWidth || 1200)
      });
      stage.dataset.state = "ready";
    } catch {
      clearCanvas(outputCanvas);
      stage.dataset.state = "empty";
    }
  };

  const observer = new MutationObserver(() => {
    render();
  });

  observer.observe(sourceImage, {
    attributes: true,
    attributeFilter: ["src", "srcset", "data-src"]
  });

  sourceImage.addEventListener("load", render);
  render();
}

function getImageSource(sourceImage) {
  return (
    sourceImage.currentSrc ||
    sourceImage.getAttribute("src") ||
    sourceImage.dataset.src ||
    ""
  ).trim();
}

function loadDecodedImage(source) {
  const sourceUrl = new URL(source, window.location.href);

  return new Promise((resolve, reject) => {
    const image = new Image();

    if (sourceUrl.origin !== window.location.origin) {
      image.crossOrigin = "anonymous";
    }

    image.decoding = "async";
    image.onload = async () => {
      try {
        if (typeof image.decode === "function") {
          await image.decode();
        }
      } catch (decodeError) {
        // Some browsers throw when decode() is called after load; ignore that case.
      }

      resolve(image);
    };
    image.onerror = () => {
      reject(new Error("Unable to load Media Viewer source image."));
    };
    image.src = sourceUrl.href;
  });
}

async function renderDitheredImage({
  image,
  canvas,
  palette,
  algorithm,
  pixelSize,
  maxWidth
}) {
  const { width, height } = getRenderSize(image, maxWidth);
  const sourceCanvas = document.createElement("canvas");
  const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
  const outputContext = canvas.getContext("2d", { willReadFrequently: true });

  sourceCanvas.width = width;
  sourceCanvas.height = height;
  canvas.width = width;
  canvas.height = height;

  disableSmoothing(sourceContext);
  disableSmoothing(outputContext);

  sourceContext.drawImage(image, 0, 0, width, height);

  await new Promise((resolve) => {
    window.requestAnimationFrame(resolve);
  });

  const imageData = sourceContext.getImageData(0, 0, width, height);
  const dithered = ditherImageData({
    imageData,
    palette,
    algorithm
  });

  outputContext.putImageData(dithered, 0, 0);

  if (pixelSize > 1) {
    addPixelation(outputContext, canvas, width, height, pixelSize);
  }
}

function getRenderSize(image, maxWidth) {
  const width = Math.min(image.naturalWidth, maxWidth);
  const height = Math.round((image.naturalHeight / image.naturalWidth) * width);

  return { width, height };
}

function clearCanvas(canvas) {
  const context = canvas.getContext("2d");

  canvas.width = 1;
  canvas.height = 1;
  context.clearRect(0, 0, 1, 1);
}

function ditherImageData({ imageData, palette, algorithm }) {
  const { width, height, data } = imageData;
  const working = new Float32Array(data.length);

  for (let i = 0; i < data.length; i += 1) {
    working[i] = data[i];
  }

  const kernel = getDitherKernel(algorithm);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const oldColor = [working[index], working[index + 1], working[index + 2]];
      const nextColor = getClosestPaletteColor(oldColor, palette);

      data[index] = nextColor[0];
      data[index + 1] = nextColor[1];
      data[index + 2] = nextColor[2];
      data[index + 3] = Math.round(working[index + 3]);

      const error = [
        oldColor[0] - nextColor[0],
        oldColor[1] - nextColor[1],
        oldColor[2] - nextColor[2]
      ];

      diffuseError(working, width, height, x, y, error, kernel);
    }
  }

  return imageData;
}

function getDitherKernel(algorithm) {
  if (String(algorithm).toLowerCase() === "floyd-steinberg") {
    return [
      [1, 0, 7 / 16],
      [-1, 1, 3 / 16],
      [0, 1, 5 / 16],
      [1, 1, 1 / 16]
    ];
  }

  return [
    [1, 0, 1 / 8],
    [2, 0, 1 / 8],
    [-1, 1, 1 / 8],
    [0, 1, 1 / 8],
    [1, 1, 1 / 8],
    [0, 2, 1 / 8]
  ];
}

function diffuseError(buffer, width, height, x, y, error, kernel) {
  for (const [dx, dy, ratio] of kernel) {
    const nextX = x + dx;
    const nextY = y + dy;

    if (nextX < 0 || nextX >= width || nextY < 0 || nextY >= height) {
      continue;
    }

    const index = (nextY * width + nextX) * 4;
    buffer[index] += error[0] * ratio;
    buffer[index + 1] += error[1] * ratio;
    buffer[index + 2] += error[2] * ratio;
  }
}

function getClosestPaletteColor(color, palette) {
  let winner = palette[0];
  let winnerDistance = Number.POSITIVE_INFINITY;

  for (const candidate of palette) {
    const distance =
      (color[0] - candidate[0]) ** 2 +
      (color[1] - candidate[1]) ** 2 +
      (color[2] - candidate[2]) ** 2;

    if (distance < winnerDistance) {
      winner = candidate;
      winnerDistance = distance;
    }
  }

  return winner;
}

function addPixelation(context, sourceCanvas, width, height, blockSize) {
  const tempCanvas = document.createElement("canvas");
  const tempContext = tempCanvas.getContext("2d");

  tempCanvas.width = Math.max(1, Math.round(width / blockSize));
  tempCanvas.height = Math.max(1, Math.round(height / blockSize));

  disableSmoothing(tempContext);
  disableSmoothing(context);

  tempContext.drawImage(sourceCanvas, 0, 0, tempCanvas.width, tempCanvas.height);

  context.clearRect(0, 0, width, height);
  context.drawImage(tempCanvas, 0, 0, tempCanvas.width, tempCanvas.height, 0, 0, width, height);
}

function disableSmoothing(context) {
  context.msImageSmoothingEnabled = false;
  context.mozImageSmoothingEnabled = false;
  context.webkitImageSmoothingEnabled = false;
  context.imageSmoothingEnabled = false;
}

function initCaseFileAccordions() {
  const files = Array.from(document.querySelectorAll("[data-case-file]"));

  if (files.length === 0) {
    return;
  }

  const setExpanded = (file, expanded) => {
    const toggle = file.querySelector("[data-case-toggle]");
    const panel = file.querySelector("[data-case-panel]");

    if (!toggle || !panel) {
      return;
    }

    file.classList.toggle("is-open", expanded);
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.textContent = expanded ? "Close" : "Read More";
    panel.hidden = !expanded;
  };

  files.forEach((file) => {
    const toggle = file.querySelector("[data-case-toggle]");

    if (!toggle) {
      return;
    }

    setExpanded(file, false);

    toggle.addEventListener("click", () => {
      const shouldOpen = toggle.getAttribute("aria-expanded") !== "true";

      files.forEach((current) => {
        setExpanded(current, current === file ? shouldOpen : false);
      });
    });
  });
}
