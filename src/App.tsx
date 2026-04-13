import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import html2canvas from "html2canvas";

type ShirtView = "front" | "back" | "left" | "right";

type DesignElement = {
  id: string;
  type: "text" | "graphic" | "image";
  x: number;
  y: number;
  scale: number;
  rotation: number;
  color: string;
  opacity: number;
  text?: string;
  fontSize?: number;
  graphic?: GraphicKey;
  imageSrc?: string;
  imageName?: string;
  imageWidth?: number;
  imageHeight?: number;
};

type UploadedAsset = {
  id: string;
  name: string;
  src: string;
  width: number;
  height: number;
};

type SavedMockup = {
  id: string;
  name: string;
  createdAt: string;
  activeView: ShirtView;
  garmentColor: string;
  textureStrength: number;
  textureZoom: number;
  designByView: Record<ShirtView, DesignElement[]>;
  uploadedAssets: UploadedAsset[];
};

type GraphicKey = "star" | "bolt" | "triangle" | "wave";

const SHIRT_VIEWS: ShirtView[] = ["front", "back", "left", "right"];

const COLOR_SWATCHES = ["#111827", "#f9fafb", "#2563eb", "#dc2626", "#059669", "#7c3aed", "#f59e0b"];

const PRINT_AREAS: Record<ShirtView, { left: number; top: number; width: number; height: number }> = {
  front: { left: 25, top: 28, width: 50, height: 52 },
  back: { left: 25, top: 28, width: 50, height: 52 },
  left: { left: 33, top: 30, width: 34, height: 50 },
  right: { left: 33, top: 30, width: 34, height: 50 },
};

const GRAPHICS: Record<GraphicKey, { label: string; path: string; viewBox: string }> = {
  star: { label: "Star", path: "M12 2.5l2.8 5.6 6.2.9-4.5 4.4 1.1 6.2L12 16.8 6.4 19.6l1.1-6.2L3 9l6.2-.9L12 2.5z", viewBox: "0 0 24 24" },
  bolt: { label: "Bolt", path: "M13.5 1.5 5 13h5l-1 9.5L19 11h-5l-.5-9.5z", viewBox: "0 0 24 24" },
  triangle: { label: "Peak", path: "M12 3 2 21h20L12 3zm0 4.8L18.2 19H5.8L12 7.8z", viewBox: "0 0 24 24" },
  wave: { label: "Wave", path: "M2 14c2.8 0 2.8-4 5.5-4s2.8 4 5.5 4 2.8-4 5.5-4 2.8 4 5.5 4v3c-2.8 0-2.8-4-5.5-4s-2.8 4-5.5 4-2.8-4-5.5-4-2.8 4-5.5 4v-3z", viewBox: "0 0 24 24" },
};

const SHIRT_IMAGE = "/images/tshirt-mock.png";
const BRAND_LOGO = "/images/939-pro-logo.png";
const MOCKUP_STORAGE_KEY = "tee-studio-saved-mockups";

const VIEW_IMAGE_TRANSFORM: Record<ShirtView, string> = {
  front: "translateX(0) scaleX(1)",
  back: "translateX(0) scaleX(-1)",
  left: "translateX(-8%) scale(0.86)",
  right: "translateX(8%) scale(0.86)",
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function createId() {
  return `id-${Math.random().toString(36).slice(2, 10)}`;
}

function isDark(hex: string) {
  const normalized = hex.replace("#", "");
  const parse = (start: number) => Number.parseInt(normalized.slice(start, start + 2), 16);
  if (normalized.length < 6 || normalized.includes("NaN")) {
    return false;
  }
  const luminance = 0.2126 * parse(0) + 0.7152 * parse(2) + 0.0722 * parse(4);
  return luminance < 140;
}

export default function App() {
  const [garmentColor, setGarmentColor] = useState("#111827");
  const [activeView, setActiveView] = useState<ShirtView>("front");
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [logoFailed, setLogoFailed] = useState(false);
  const [textDraft, setTextDraft] = useState("New Drop");
  const [graphicDraft, setGraphicDraft] = useState<GraphicKey>("star");
  const [textureStrength, setTextureStrength] = useState(38);
  const [textureZoom, setTextureZoom] = useState(7);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [uploadedAssets, setUploadedAssets] = useState<UploadedAsset[]>([]);
  const [mockupName, setMockupName] = useState("My Mockup");
  const [savedMockups, setSavedMockups] = useState<SavedMockup[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [isSnapshotMode, setIsSnapshotMode] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const printAreaRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);

  const [designByView, setDesignByView] = useState<Record<ShirtView, DesignElement[]>>({
    front: [],
    back: [],
    left: [],
    right: [],
  });

  const activeElements = designByView[activeView];

  useEffect(() => {
    try {
      const raw = localStorage.getItem(MOCKUP_STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as SavedMockup[];
      if (Array.isArray(parsed)) {
        setSavedMockups(parsed);
      }
    } catch {
      setSavedMockups([]);
    }
  }, []);

  const selectedElement = useMemo(
    () => activeElements.find((element) => element.id === selectedId) ?? null,
    [activeElements, selectedId]
  );

  const updateSelected = useCallback(
    (updater: (element: DesignElement) => DesignElement) => {
      if (!selectedId) {
        return;
      }
      setDesignByView((previous) => ({
        ...previous,
        [activeView]: previous[activeView].map((element) =>
          element.id === selectedId ? updater(element) : element
        ),
      }));
    },
    [activeView, selectedId]
  );

  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      const dragState = draggingRef.current;
      const printArea = printAreaRef.current;
      if (!dragState || !printArea) {
        return;
      }

      const bounds = printArea.getBoundingClientRect();
      const pointerX = ((event.clientX - bounds.left) / bounds.width) * 100;
      const pointerY = ((event.clientY - bounds.top) / bounds.height) * 100;
      const x = clamp(pointerX - dragState.offsetX, 0, 100);
      const y = clamp(pointerY - dragState.offsetY, 0, 100);

      setDesignByView((previous) => ({
        ...previous,
        [activeView]: previous[activeView].map((element) =>
          element.id === dragState.id ? { ...element, x, y } : element
        ),
      }));
    },
    [activeView]
  );

  const onPointerUp = useCallback(() => {
    draggingRef.current = null;
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
  }, [onPointerMove]);

  useEffect(() => {
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [onPointerMove, onPointerUp]);

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    const stillExists = activeElements.some((element) => element.id === selectedId);
    if (!stillExists) {
      setSelectedId(null);
    }
  }, [activeElements, selectedId]);

  const addText = () => {
    setDesignByView((previous) => ({
      ...previous,
      [activeView]: [
        ...previous[activeView],
        {
          id: createId(),
          type: "text",
          x: 50,
          y: 50,
          scale: 1,
          rotation: 0,
          color: "#f9fafb",
          opacity: 1,
          text: textDraft.trim() || "Text",
          fontSize: 30,
        },
      ],
    }));
  };

  const addGraphic = () => {
    setDesignByView((previous) => ({
      ...previous,
      [activeView]: [
        ...previous[activeView],
        {
          id: createId(),
          type: "graphic",
          x: 50,
          y: 50,
          scale: 1,
          rotation: 0,
          color: "#f9fafb",
          opacity: 1,
          graphic: graphicDraft,
        },
      ],
    }));
  };

  const addImageAsset = (asset: UploadedAsset) => {
    setDesignByView((previous) => ({
      ...previous,
      [activeView]: [
        ...previous[activeView],
        {
          id: createId(),
          type: "image",
          x: 50,
          y: 50,
          scale: 1,
          rotation: 0,
          color: "#ffffff",
          opacity: 1,
          imageSrc: asset.src,
          imageName: asset.name,
          imageWidth: asset.width,
          imageHeight: asset.height,
        },
      ],
    }));
  };

  const persistMockups = (next: SavedMockup[]) => {
    setSavedMockups(next);
    localStorage.setItem(MOCKUP_STORAGE_KEY, JSON.stringify(next));
  };

  const saveMockup = () => {
    const payload: SavedMockup = {
      id: createId(),
      name: mockupName.trim() || `Mockup ${savedMockups.length + 1}`,
      createdAt: new Date().toISOString(),
      activeView,
      garmentColor,
      textureStrength,
      textureZoom,
      designByView,
      uploadedAssets,
    };
    const next = [payload, ...savedMockups].slice(0, 20);
    persistMockups(next);
    setActionMessage(`Saved \"${payload.name}\"`);
  };

  const loadMockup = (mockup: SavedMockup) => {
    setActiveView(mockup.activeView);
    setGarmentColor(mockup.garmentColor);
    setTextureStrength(mockup.textureStrength);
    setTextureZoom(mockup.textureZoom);
    setDesignByView(mockup.designByView);
    setUploadedAssets(mockup.uploadedAssets);
    setSelectedId(null);
    setActionMessage(`Loaded \"${mockup.name}\"`);
  };

  const deleteMockup = (id: string) => {
    const next = savedMockups.filter((mockup) => mockup.id !== id);
    persistMockups(next);
  };

  const exportMockup = async () => {
    const stage = previewRef.current;
    if (!stage) {
      return;
    }

    setIsExporting(true);
    setIsSnapshotMode(true);
    setSelectedId(null);

    try {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      const canvas = await html2canvas(stage, {
        backgroundColor: null,
        scale: 2,
        useCORS: true,
      });
      const fileName = `${(mockupName.trim() || "mockup").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
      const link = document.createElement("a");
      link.download = fileName;
      link.href = canvas.toDataURL("image/png");
      link.click();
      setActionMessage(`Exported ${fileName}`);
    } finally {
      setIsSnapshotMode(false);
      setIsExporting(false);
    }
  };

  const onUploadAssets = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) {
      return;
    }

    const loadedResults = await Promise.allSettled(
      files
        .filter((file) => file.type.startsWith("image/"))
        .map(
          (file) =>
            new Promise<UploadedAsset>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => {
                const src = typeof reader.result === "string" ? reader.result : "";
                if (!src) {
                  reject(new Error("Unable to read image file."));
                  return;
                }
                const image = new Image();
                image.onload = () => {
                  resolve({
                    id: createId(),
                    name: file.name,
                    src,
                    width: image.naturalWidth || 120,
                    height: image.naturalHeight || 120,
                  });
                };
                image.onerror = () => reject(new Error("Invalid image file."));
                image.src = src;
              };
              reader.onerror = () => reject(new Error("Unable to load file."));
              reader.readAsDataURL(file);
            })
        )
    );

    const loadedAssets = loadedResults
      .filter((result): result is PromiseFulfilledResult<UploadedAsset> => result.status === "fulfilled")
      .map((result) => result.value);

    setUploadedAssets((previous) => [...loadedAssets, ...previous].slice(0, 12));
    event.target.value = "";
  };

  const startDragging = (event: React.PointerEvent, element: DesignElement) => {
    event.preventDefault();
    event.stopPropagation();
    const printArea = printAreaRef.current;
    if (!printArea) {
      return;
    }

    const bounds = printArea.getBoundingClientRect();
    const pointerX = ((event.clientX - bounds.left) / bounds.width) * 100;
    const pointerY = ((event.clientY - bounds.top) / bounds.height) * 100;

    draggingRef.current = {
      id: element.id,
      offsetX: pointerX - element.x,
      offsetY: pointerY - element.y,
    };
    setSelectedId(element.id);

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  const textureOpacity = textureStrength / 100;
  const printArea = PRINT_AREAS[activeView];
  const printAreaTone = isDark(garmentColor)
    ? isDarkMode
      ? "rgba(255,255,255,0.35)"
      : "rgba(255,255,255,0.18)"
    : isDarkMode
      ? "rgba(255,255,255,0.22)"
      : "rgba(17,24,39,0.2)";
  const pageTheme = isDarkMode ? "bg-slate-950 text-slate-100" : "bg-slate-100 text-slate-900";
  const panelTheme = isDarkMode ? "border-slate-800 bg-slate-900" : "border-slate-200 bg-white";
  const mutedTextTheme = isDarkMode ? "text-slate-400" : "text-slate-600";
  const inputTheme = isDarkMode
    ? "border-slate-700 bg-slate-950 text-slate-100"
    : "border-slate-300 bg-white text-slate-900";
  const softSurfaceTheme = isDarkMode ? "bg-slate-800" : "bg-slate-100";
  const secondaryTextTheme = isDarkMode ? "text-slate-300" : "text-slate-600";
  const primaryButtonTheme = isDarkMode ? "bg-cyan-500 text-slate-950" : "bg-slate-900 text-white";
  const destructiveButtonTheme = isDarkMode
    ? "border-red-700 text-red-300"
    : "border-red-300 text-red-700";

  return (
    <div className={`min-h-screen p-6 transition-colors lg:p-10 ${pageTheme}`}>
      <div className="mx-auto mb-6 flex w-full max-w-7xl items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {!logoFailed ? (
            <img
              src={BRAND_LOGO}
              alt="939 PRO"
              className="h-14 w-14 rounded-xl object-cover"
              onError={() => setLogoFailed(true)}
            />
          ) : null}
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-cyan-400">939 PRO</p>
            <h1 className="text-xl font-semibold">Custom Tee Studio</h1>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsDarkMode((previous) => !previous)}
          className={`flex items-center gap-3 rounded-full border px-3 py-2 text-sm transition-colors ${isDarkMode ? "border-slate-700 bg-slate-900" : "border-slate-300 bg-white"}`}
          aria-label="Toggle dark mode"
        >
          <span className={secondaryTextTheme}>{isDarkMode ? "Dark" : "Light"} mode</span>
          <span className={`relative h-6 w-11 rounded-full ${isDarkMode ? "bg-cyan-500" : "bg-slate-300"}`}>
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${isDarkMode ? "translate-x-5" : "translate-x-0.5"}`}
            />
          </span>
        </button>
      </div>

      <div className="mx-auto grid max-w-7xl gap-6 lg:grid-cols-[360px_minmax(460px,1fr)_320px]">
        <section className={`space-y-5 rounded-2xl border p-5 ${panelTheme}`}>
          <p className={`text-sm ${mutedTextTheme}`}>Pick garment color, switch views, and position text or graphics in the print zone.</p>

          <div className={`space-y-2 rounded-xl border p-3 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
            <h2 className="text-sm font-medium">Save And Export</h2>
            <input
              type="text"
              value={mockupName}
              onChange={(event) => setMockupName(event.target.value)}
              className={`w-full rounded-lg border px-3 py-2 text-sm ${inputTheme}`}
              placeholder="Mockup name"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={`rounded-lg px-3 py-2 text-sm font-medium ${primaryButtonTheme}`}
                onClick={saveMockup}
              >
                Save Mockup
              </button>
              <button
                type="button"
                className={`rounded-lg border px-3 py-2 text-sm font-medium ${inputTheme}`}
                onClick={exportMockup}
                disabled={isExporting}
              >
                {isExporting ? "Exporting..." : "Export PNG"}
              </button>
            </div>
            {actionMessage ? <p className={`text-xs ${mutedTextTheme}`}>{actionMessage}</p> : null}
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-medium">Garment Color</h2>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={`Set garment color ${color}`}
                  className={`h-8 w-8 rounded-full border ${isDarkMode ? "border-slate-600" : "border-slate-300"}`}
                  style={{ backgroundColor: color }}
                  onClick={() => setGarmentColor(color)}
                />
              ))}
              <input
                aria-label="Custom garment color"
                type="color"
                value={garmentColor}
                onChange={(event) => setGarmentColor(event.target.value)}
                className={`h-8 w-10 cursor-pointer rounded border p-1 ${inputTheme}`}
              />
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-medium">Add Text</h2>
            <input
              type="text"
              value={textDraft}
              onChange={(event) => setTextDraft(event.target.value)}
              className={`w-full rounded-lg border px-3 py-2 text-sm ${inputTheme}`}
              placeholder="Type your slogan"
            />
            <button
              type="button"
              className={`w-full rounded-lg px-3 py-2 text-sm font-medium ${primaryButtonTheme}`}
              onClick={addText}
            >
              Place Text
            </button>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-medium">Add Graphic</h2>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(GRAPHICS) as GraphicKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setGraphicDraft(key)}
                   className={`rounded-lg border px-3 py-2 text-sm ${graphicDraft === key ? (isDarkMode ? "border-cyan-400 bg-cyan-400 text-slate-950" : "border-slate-900 bg-slate-900 text-white") : inputTheme}`}
                >
                  {GRAPHICS[key].label}
                </button>
              ))}
            </div>
            <button
              type="button"
               className={`w-full rounded-lg px-3 py-2 text-sm font-medium ${primaryButtonTheme}`}
              onClick={addGraphic}
            >
              Place Graphic
            </button>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-medium">Import Logo / Image</h2>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={onUploadAssets}
               className={`w-full rounded-lg border px-3 py-2 text-sm ${inputTheme}`}
            />
            {uploadedAssets.length ? (
               <div className={`grid max-h-48 grid-cols-3 gap-2 overflow-auto rounded-lg border p-2 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
                {uploadedAssets.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => addImageAsset(asset)}
                     className={`overflow-hidden rounded-md border ${isDarkMode ? "border-slate-600" : "border-slate-300"}`}
                    title={`Place ${asset.name}`}
                  >
                     <img src={asset.src} alt={asset.name} className={`h-16 w-full object-contain ${isDarkMode ? "bg-slate-800" : "bg-slate-50"}`} />
                  </button>
                ))}
              </div>
            ) : (
               <p className={`text-xs ${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>Upload PNG, JPG, or SVG files, then click a thumbnail to place it.</p>
            )}
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-medium">Saved Mockups</h2>
            {savedMockups.length ? (
              <div className={`max-h-52 space-y-2 overflow-auto rounded-lg border p-2 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
                {savedMockups.map((mockup) => (
                  <div
                    key={mockup.id}
                    className={`flex items-center justify-between rounded-md border px-2 py-1.5 text-xs ${isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-slate-50"}`}
                  >
                    <div>
                      <p className="font-medium">{mockup.name}</p>
                      <p className={mutedTextTheme}>{new Date(mockup.createdAt).toLocaleString()}</p>
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        className={`rounded-md px-2 py-1 ${isDarkMode ? "bg-cyan-500 text-slate-950" : "bg-slate-900 text-white"}`}
                        onClick={() => loadMockup(mockup)}
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        className={`rounded-md border px-2 py-1 ${destructiveButtonTheme}`}
                        onClick={() => deleteMockup(mockup.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className={`text-xs ${mutedTextTheme}`}>Save versions of your design to reload and export later.</p>
            )}
          </div>
        </section>

        <section className={`rounded-2xl border p-5 ${panelTheme}`}>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-medium">Shirt View</h2>
            <div className={`flex gap-1 rounded-lg p-1 ${softSurfaceTheme}`}>
              {SHIRT_VIEWS.map((view) => (
                <button
                  key={view}
                  type="button"
                  onClick={() => setActiveView(view)}
                   className={`rounded-md px-3 py-1.5 text-sm capitalize ${activeView === view ? (isDarkMode ? "bg-cyan-400 text-slate-950" : "bg-slate-900 text-white") : secondaryTextTheme}`}
                >
                  {view}
                </button>
              ))}
            </div>
          </div>

          <div ref={previewRef} className="relative mx-auto h-[520px] w-full max-w-[430px]">
            <div className="absolute inset-0">
              <img
                src={SHIRT_IMAGE}
                alt={`${activeView} shirt mock`}
                className="absolute inset-0 h-full w-full object-contain"
                style={{ transform: VIEW_IMAGE_TRANSFORM[activeView], transformOrigin: "center" }}
              />
              <div
                className="absolute inset-0 h-full w-full"
                style={{
                  backgroundColor: garmentColor,
                  opacity: 0.9,
                  mixBlendMode: "multiply",
                  WebkitMaskImage: `url(${SHIRT_IMAGE})`,
                  WebkitMaskPosition: "center",
                  WebkitMaskRepeat: "no-repeat",
                  WebkitMaskSize: "contain",
                  maskImage: `url(${SHIRT_IMAGE})`,
                  maskPosition: "center",
                  maskRepeat: "no-repeat",
                  maskSize: "contain",
                  transform: VIEW_IMAGE_TRANSFORM[activeView],
                  transformOrigin: "center",
                }}
              />
              <div
                className="absolute inset-0 h-full w-full"
                style={{
                  backgroundImage:
                    "linear-gradient(45deg, rgba(255,255,255,0.18) 25%, transparent 25%), linear-gradient(-45deg, rgba(15,23,42,0.16) 25%, transparent 25%)",
                  backgroundSize: `${textureZoom}px ${textureZoom}px`,
                  opacity: 0.28 + textureOpacity * 0.45,
                  mixBlendMode: "soft-light",
                  WebkitMaskImage: `url(${SHIRT_IMAGE})`,
                  WebkitMaskPosition: "center",
                  WebkitMaskRepeat: "no-repeat",
                  WebkitMaskSize: "contain",
                  maskImage: `url(${SHIRT_IMAGE})`,
                  maskPosition: "center",
                  maskRepeat: "no-repeat",
                  maskSize: "contain",
                  transform: VIEW_IMAGE_TRANSFORM[activeView],
                  transformOrigin: "center",
                }}
              />
            </div>

            <div
              ref={printAreaRef}
              className="absolute overflow-hidden"
              style={{
                left: `${printArea.left}%`,
                top: `${printArea.top}%`,
                width: `${printArea.width}%`,
                height: `${printArea.height}%`,
                border: isSnapshotMode ? "none" : `2px dashed ${printAreaTone}`,
              }}
              onPointerDown={() => setSelectedId(null)}
            >
              {activeElements.map((element) => {
                const isSelected = selectedId === element.id;
                return (
                  <div
                    key={element.id}
                     className={`absolute cursor-grab select-none ${isSelected && !isSnapshotMode ? (isDarkMode ? "ring-2 ring-cyan-400" : "ring-2 ring-blue-500") : ""}`}
                    style={{
                      left: `${element.x}%`,
                      top: `${element.y}%`,
                      transform: `translate(-50%, -50%) rotate(${element.rotation}deg) scale(${element.scale})`,
                      transformOrigin: "center",
                    }}
                    onPointerDown={(event) => startDragging(event, element)}
                  >
                    {element.type === "text" ? (
                      <span
                        style={{
                          color: element.color,
                          opacity: element.opacity,
                          fontSize: `${element.fontSize}px`,
                          fontWeight: 700,
                          letterSpacing: "0.02em",
                          textShadow: "0 1px 1px rgba(0,0,0,0.28)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {element.text}
                      </span>
                    ) : element.type === "graphic" ? (
                      <svg
                        viewBox={GRAPHICS[element.graphic ?? "star"].viewBox}
                        className="h-20 w-20"
                        fill={element.color}
                        style={{ opacity: element.opacity }}
                      >
                        <path d={GRAPHICS[element.graphic ?? "star"].path} />
                      </svg>
                    ) : (
                      <img
                        src={element.imageSrc}
                        alt={element.imageName ?? "uploaded artwork"}
                        className="object-contain"
                        style={{
                          width: `${Math.max(52, Math.min(140, (element.imageWidth ?? 120) / 2.3))}px`,
                          height: `${Math.max(52, Math.min(140, (element.imageHeight ?? 120) / 2.3))}px`,
                          opacity: element.opacity,
                          pointerEvents: "none",
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className={`space-y-5 rounded-2xl border p-5 ${panelTheme}`}>
          <div className="space-y-2">
            <h2 className="text-sm font-medium">Fabric Texture Preview</h2>
            <div
               className={`h-44 w-full rounded-xl border ${isDarkMode ? "border-slate-700" : "border-slate-300"}`}
              style={{
                backgroundColor: garmentColor,
                backgroundImage:
                  "linear-gradient(45deg, rgba(255,255,255,0.18) 25%, transparent 25%), linear-gradient(-45deg, rgba(15,23,42,0.16) 25%, transparent 25%)",
                backgroundSize: `${textureZoom}px ${textureZoom}px`,
                opacity: 0.55 + textureOpacity * 0.5,
              }}
            />
             <label className={`block text-xs ${mutedTextTheme}`}>
              Texture Strength {textureStrength}%
              <input
                type="range"
                min={0}
                max={90}
                value={textureStrength}
                onChange={(event) => setTextureStrength(Number(event.target.value))}
                className="mt-2 w-full"
              />
            </label>
             <label className={`block text-xs ${mutedTextTheme}`}>
              Thread Scale {textureZoom}px
              <input
                type="range"
                min={4}
                max={14}
                value={textureZoom}
                onChange={(event) => setTextureZoom(Number(event.target.value))}
                className="mt-2 w-full"
              />
            </label>
          </div>

           <div className={`space-y-2 border-t pt-4 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
            <h2 className="text-sm font-medium">Selected Layer</h2>
            {selectedElement ? (
              <>
                 <label className={`block text-xs ${mutedTextTheme}`}>
                  Scale {selectedElement.scale.toFixed(2)}x
                  <input
                    type="range"
                    min={0.5}
                    max={2.4}
                    step={0.05}
                    value={selectedElement.scale}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      updateSelected((element) => ({ ...element, scale: value }));
                    }}
                    className="mt-2 w-full"
                  />
                </label>

                 <label className={`block text-xs ${mutedTextTheme}`}>
                  Rotation {Math.round(selectedElement.rotation)} deg
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={selectedElement.rotation}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      updateSelected((element) => ({ ...element, rotation: value }));
                    }}
                    className="mt-2 w-full"
                  />
                </label>

                {selectedElement.type !== "image" ? (
                   <label className={`block text-xs ${mutedTextTheme}`}>
                    Ink Color
                    <input
                      type="color"
                      value={selectedElement.color}
                      onChange={(event) => {
                        const value = event.target.value;
                        updateSelected((element) => ({ ...element, color: value }));
                      }}
                       className={`mt-2 h-9 w-full rounded border p-1 ${inputTheme}`}
                    />
                  </label>
                ) : null}

                 <label className={`block text-xs ${mutedTextTheme}`}>
                  Opacity {Math.round(selectedElement.opacity * 100)}%
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={Math.round(selectedElement.opacity * 100)}
                    onChange={(event) => {
                      const value = Number(event.target.value) / 100;
                      updateSelected((element) => ({ ...element, opacity: value }));
                    }}
                    className="mt-2 w-full"
                  />
                </label>

                {selectedElement.type === "image" ? (
                   <p className={`text-xs ${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>Image layer: {selectedElement.imageName ?? "Uploaded asset"}</p>
                ) : null}

                {selectedElement.type === "text" ? (
                  <>
                     <label className={`block text-xs ${mutedTextTheme}`}>
                      Text
                      <input
                        type="text"
                        value={selectedElement.text ?? ""}
                        onChange={(event) => {
                          const value = event.target.value;
                          updateSelected((element) => ({ ...element, text: value }));
                        }}
                         className={`mt-2 w-full rounded-lg border px-3 py-2 text-sm ${inputTheme}`}
                      />
                    </label>

                     <label className={`block text-xs ${mutedTextTheme}`}>
                      Font Size {selectedElement.fontSize}px
                      <input
                        type="range"
                        min={14}
                        max={80}
                        value={selectedElement.fontSize}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          updateSelected((element) => ({ ...element, fontSize: value }));
                        }}
                        className="mt-2 w-full"
                      />
                    </label>
                  </>
                ) : null}

                <button
                  type="button"
                   className={`w-full rounded-lg border px-3 py-2 text-sm ${destructiveButtonTheme}`}
                  onClick={() => {
                    if (!selectedId) {
                      return;
                    }
                    setDesignByView((previous) => ({
                      ...previous,
                      [activeView]: previous[activeView].filter((element) => element.id !== selectedId),
                    }));
                    setSelectedId(null);
                  }}
                >
                  Delete Layer
                </button>
              </>
            ) : (
               <p className={`text-sm ${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>Select text or a graphic inside the print area to edit it.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
