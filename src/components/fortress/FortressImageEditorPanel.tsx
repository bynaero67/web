import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  FlipHorizontal,
  FlipVertical,
  HardDrive,
  Image as ImageIcon,
  RotateCw,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { cn } from '../../lib/designSystem';
import { NaeroButton, NaeroToggleButton } from '../buttons';
import { NaeroDropdown } from '../dropdowns';
import { NaeroInput } from '../inputs';
import { PercentageSlider, StandardSlider } from '../sliders';
import { NaeroToggle } from '../toggles';
import { useToast } from '../ui/Toast';
import type { MediaHostItem } from './FortressMediaHostPanel';

type OutputFormat = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/avif' | 'image/x-icon';
type FitMode = 'stretch' | 'contain' | 'cover';

const FORMAT_OPTIONS: Array<{ value: OutputFormat; label: string; ext: string; lossy: boolean }> = [
  { value: 'image/png', label: 'PNG (.png · Lossless)', ext: 'png', lossy: false },
  { value: 'image/webp', label: 'WebP (.webp · Modern)', ext: 'webp', lossy: true },
  { value: 'image/jpeg', label: 'JPEG (.jpg · Compact)', ext: 'jpg', lossy: true },
  { value: 'image/avif', label: 'AVIF (.avif · Ultra)', ext: 'avif', lossy: true },
  { value: 'image/x-icon', label: 'ICO (.ico · Favicon)', ext: 'ico', lossy: false },
];

function buildPngWrappedIco(pngBytes: Uint8Array, width: number, height: number): Blob {
  const wByte = width >= 256 ? 0 : width;
  const hByte = height >= 256 ? 0 : height;
  const header = new Uint8Array(22);
  const view = new DataView(header.buffer);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type 1 = icon
  view.setUint16(4, 1, true); // 1 image
  header[6] = wByte;
  header[7] = hByte;
  header[8] = 0; // palette colors
  header[9] = 0; // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, pngBytes.byteLength, true);
  view.setUint32(18, 22, true); // offset
  const combined = new Uint8Array(22 + pngBytes.byteLength);
  combined.set(header, 0);
  combined.set(pngBytes, 22);
  return new Blob([combined], { type: 'image/x-icon' });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FortressImageEditorPanel() {
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState('edited-image');
  const [origDims, setOrigDims] = useState<{ w: number; h: number } | null>(null);
  const [widthInput, setWidthInput] = useState('1024');
  const [heightInput, setHeightInput] = useState('1024');
  const [lockAspect, setLockAspect] = useState(true);
  const [format, setFormat] = useState<OutputFormat>('image/webp');
  const [quality, setQuality] = useState(90);
  const [fitMode, setFitMode] = useState<FitMode>('stretch');
  const [matteBlack, setMatteBlack] = useState(true);
  const [rotateDeg, setRotateDeg] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [outputPreviewUrl, setOutputPreviewUrl] = useState<string | null>(null);
  const [hosting, setHosting] = useState(false);
  const [hostedImages, setHostedImages] = useState<MediaHostItem[]>([]);
  const [selectedHostedId, setSelectedHostedId] = useState('');

  const imgRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    void apiFetch<{ items?: MediaHostItem[] }>('/api/fortress/media').then((res) => {
      if (res.ok && res.data.items) {
        setHostedImages(res.data.items.filter((i) => i.category === 'image'));
      }
    });
  }, []);

  const loadImageSrc = (url: string, name: string) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
      setSourceUrl(url);
      setSourceName(name.replace(/\.[^.]+$/, '') || 'edited-image');
      setOrigDims({ w: img.naturalWidth, h: img.naturalHeight });
      setWidthInput(String(img.naturalWidth));
      setHeightInput(String(img.naturalHeight));
      setRotateDeg(0);
      setFlipX(false);
      setFlipY(false);
      setBrightness(100);
      setContrast(100);
      setSaturate(100);
    };
    img.onerror = () => {
      toast({ type: 'error', title: 'Unable to Decode Image', description: 'Check image file format.' });
    };
    img.src = url;
  };

  const renderCanvasOutput = useCallback(async () => {
    const img = imgRef.current;
    if (!img) return;

    const targetW = Math.min(4096, Math.max(16, Math.round(Number(widthInput) || img.naturalWidth)));
    const targetH = Math.min(4096, Math.max(16, Math.round(Number(heightInput) || img.naturalHeight)));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (format === 'image/jpeg' || matteBlack) {
      if (format === 'image/jpeg') {
        ctx.fillStyle = matteBlack ? '#050505' : '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
      }
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)`;

    ctx.translate(targetW / 2, targetH / 2);
    ctx.rotate((rotateDeg * Math.PI) / 180);
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);

    const rotatedOdd = rotateDeg % 180 !== 0;
    const availW = rotatedOdd ? targetH : targetW;
    const availH = rotatedOdd ? targetW : targetH;
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;

    let drawW = availW;
    let drawH = availH;
    if (fitMode === 'contain') {
      const scale = Math.min(availW / srcW, availH / srcH);
      drawW = srcW * scale;
      drawH = srcH * scale;
    } else if (fitMode === 'cover') {
      const scale = Math.max(availW / srcW, availH / srcH);
      drawW = srcW * scale;
      drawH = srcH * scale;
    }

    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    let blob: Blob | null = null;
    if (format === 'image/x-icon') {
      const icoSize = Math.min(256, Math.max(16, Math.min(targetW, targetH)));
      const icoCanvas = document.createElement('canvas');
      icoCanvas.width = icoSize;
      icoCanvas.height = icoSize;
      const icoCtx = icoCanvas.getContext('2d');
      icoCtx?.drawImage(canvas, 0, 0, icoSize, icoSize);
      const pngBlob = await new Promise<Blob | null>((res) => icoCanvas.toBlob(res, 'image/png'));
      if (pngBlob) {
        const bytes = new Uint8Array(await pngBlob.arrayBuffer());
        blob = buildPngWrappedIco(bytes, icoSize, icoSize);
      }
    } else {
      blob = await new Promise<Blob | null>((res) =>
        canvas.toBlob(res, format, Math.min(1, Math.max(0.05, quality / 100)))
      );
      if (!blob && format === 'image/avif') {
        // Graceful fallback if browser doesn't have AVIF canvas encoder
        blob = await new Promise<Blob | null>((res) =>
          canvas.toBlob(res, 'image/webp', Math.min(1, Math.max(0.05, quality / 100)))
        );
      }
    }

    if (blob) {
      setOutputBlob(blob);
      setOutputPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob!);
      });
    }
  }, [brightness, contrast, fitMode, flipX, flipY, format, heightInput, matteBlack, quality, rotateDeg, saturate, widthInput]);

  useEffect(() => {
    if (!sourceUrl) return;
    const timer = window.setTimeout(() => void renderCanvasOutput(), 120);
    return () => window.clearTimeout(timer);
  }, [renderCanvasOutput, sourceUrl]);

  const handleWidthChange = (nextVal: string) => {
    setWidthInput(nextVal);
    if (lockAspect && origDims && origDims.w > 0) {
      const parsedW = Number(nextVal);
      if (Number.isFinite(parsedW) && parsedW > 0) {
        setHeightInput(String(Math.max(16, Math.round((parsedW * origDims.h) / origDims.w))));
      }
    }
  };

  const handleHeightChange = (nextVal: string) => {
    setHeightInput(nextVal);
    if (lockAspect && origDims && origDims.h > 0) {
      const parsedH = Number(nextVal);
      if (Number.isFinite(parsedH) && parsedH > 0) {
        setWidthInput(String(Math.max(16, Math.round((parsedH * origDims.w) / origDims.h))));
      }
    }
  };

  const applyPreset = (w: number, h: number) => {
    setWidthInput(String(w));
    setHeightInput(String(h));
  };

  const applyScale = (factor: number) => {
    if (!origDims) return;
    setWidthInput(String(Math.min(4096, Math.max(16, Math.round(origDims.w * factor)))));
    setHeightInput(String(Math.min(4096, Math.max(16, Math.round(origDims.h * factor)))));
  };

  const formatMeta = FORMAT_OPTIONS.find((f) => f.value === format) || FORMAT_OPTIONS[0];

  const handleDownload = () => {
    if (!outputBlob) return;
    const url = URL.createObjectURL(outputBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sourceName}-${widthInput}x${heightInput}.${formatMeta.ext}`;
    a.click();
    URL.revokeObjectURL(url);
    toast({
      type: 'success',
      title: 'Image Downloaded',
      description: `${widthInput}×${heightInput} · ${formatMeta.ext.toUpperCase()} (${formatBytes(outputBlob.size)})`,
    });
  };

  const handleHostOutput = async () => {
    if (!outputBlob) return;
    setHosting(true);
    const filename = `${sourceName}-${widthInput}x${heightInput}.${formatMeta.ext}`;
    const res = await fetch('/api/fortress/media/upload', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'x-naero-filename': filename,
        'x-naero-mimetype': outputBlob.type || format,
      },
      body: outputBlob,
    });
    const data = (await res.json().catch(() => ({}))) as { item?: MediaHostItem; error?: string };
    setHosting(false);
    if (res.ok && data.item) {
      setHostedImages((prev) => [data.item!, ...prev]);
      toast({
        type: 'success',
        title: 'Converted Image Hosted',
        description: `Live at /api/media/${data.item.id}`,
      });
    } else {
      toast({
        type: 'error',
        title: 'Host Upload Failed',
        description: data.error || 'Could not save converted image to Media Host.',
      });
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left: Controls */}
      <div className="xl:col-span-5 rounded-[14px] bg-[#08090B] border border-[#24262B] p-6 space-y-5 h-fit">
        <div>
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-white" />
            <span>Image Converter & Resizer</span>
          </h2>
          <p className="text-xs text-[#D8D8D5] mt-1">
            Change image format (PNG, WebP, JPEG, AVIF, ICO), exact pixel resolution, and polish directly in-browser.
          </p>
        </div>

        {/* Source Picker */}
        <div className="space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    loadImageSrc(reader.result, file.name);
                  }
                };
                reader.readAsDataURL(file);
              }
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap gap-2">
            <NaeroButton
              variant="secondary"
              size="sm"
              leftIcon={<Upload className="w-3.5 h-3.5" />}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload Image
            </NaeroButton>
            {hostedImages.length > 0 && (
              <div className="flex-1 min-w-[180px]">
                <NaeroDropdown
                  placeholder="Or load from Media Host..."
                  value={selectedHostedId}
                  onChange={(id) => {
                    setSelectedHostedId(id);
                    const found = hostedImages.find((h) => h.id === id);
                    if (found) {
                      loadImageSrc(`/api/media/${found.id}`, found.originalName);
                    }
                  }}
                  options={hostedImages.map((img) => ({
                    value: img.id,
                    label: img.originalName,
                    description: formatBytes(img.sizeBytes),
                  }))}
                />
              </div>
            )}
          </div>
        </div>

        {/* Output Format */}
        <div className="space-y-4 pt-2 border-t border-[#24262B]">
          <NaeroDropdown
            label="Output Image Type / Format"
            value={format}
            onChange={(v) => setFormat(v as OutputFormat)}
            options={FORMAT_OPTIONS.map((f) => ({
              value: f.value,
              label: f.label,
            }))}
          />

          <PercentageSlider
            label={formatMeta.lossy ? 'Compression Quality' : 'Quality (Lossless Format)'}
            value={quality}
            onChange={setQuality}
            disabled={!formatMeta.lossy}
          />

          {format === 'image/jpeg' && (
            <NaeroToggle
              variant="settings"
              checked={matteBlack}
              onCheckedChange={setMatteBlack}
              label="Dark Matte Background"
              description="Fill transparent PNG pixels with #050505 when exporting JPEG (OFF uses white)."
            />
          )}
        </div>

        {/* Resolution */}
        <div className="space-y-3 pt-2 border-t border-[#24262B]">
          <div className="grid grid-cols-2 gap-3">
            <NaeroInput
              label="Width (px)"
              variant="number"
              value={widthInput}
              onValueChange={handleWidthChange}
              min={16}
              max={4096}
              step={16}
              disabled={!sourceUrl}
            />
            <NaeroInput
              label="Height (px)"
              variant="number"
              value={heightInput}
              onValueChange={handleHeightChange}
              min={16}
              max={4096}
              step={16}
              disabled={!sourceUrl}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <NaeroDropdown
              label="Resize Fit Mode"
              value={fitMode}
              onChange={(v) => setFitMode(v as FitMode)}
              options={[
                { value: 'stretch', label: 'Stretch Exact' },
                { value: 'contain', label: 'Contain (Keep All)' },
                { value: 'cover', label: 'Cover (Crop Center)' },
              ]}
            />
            <div className="pb-1.5">
              <NaeroToggle
                variant="standard"
                checked={lockAspect}
                onCheckedChange={setLockAspect}
                label="Lock Aspect Ratio"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { label: '512×512', fn: () => applyPreset(512, 512) },
              { label: '1024×1024', fn: () => applyPreset(1024, 1024) },
              { label: '720p', fn: () => applyPreset(1280, 720) },
              { label: '1080p', fn: () => applyPreset(1920, 1080) },
              { label: '50%', fn: () => applyScale(0.5) },
              { label: '200%', fn: () => applyScale(2) },
              {
                label: 'Reset',
                fn: () => origDims && applyPreset(origDims.w, origDims.h),
              },
            ].map((p) => (
              <NaeroButton
                key={p.label}
                size="xs"
                variant="secondary"
                disabled={!sourceUrl}
                onClick={p.fn}
              >
                {p.label}
              </NaeroButton>
            ))}
          </div>
        </div>

        {/* Transform & Tone */}
        <div className="space-y-4 pt-2 border-t border-[#24262B]">
          <div className="flex flex-wrap items-center gap-2">
            <NaeroButton
              size="xs"
              variant="secondary"
              disabled={!sourceUrl}
              leftIcon={<RotateCw className="w-3.5 h-3.5" />}
              onClick={() => setRotateDeg((d) => (d + 90) % 360)}
            >
              Rotate 90° ({rotateDeg}°)
            </NaeroButton>
            <NaeroToggleButton
              size="xs"
              disabled={!sourceUrl}
              pressed={flipX}
              onPressedChange={setFlipX}
              icon={<FlipHorizontal className="w-3.5 h-3.5" />}
            >
              Flip H
            </NaeroToggleButton>
            <NaeroToggleButton
              size="xs"
              disabled={!sourceUrl}
              pressed={flipY}
              onPressedChange={setFlipY}
              icon={<FlipVertical className="w-3.5 h-3.5" />}
            >
              Flip V
            </NaeroToggleButton>
          </div>

          <StandardSlider label="Brightness" min={40} max={180} unit="%" value={brightness} onChange={setBrightness} disabled={!sourceUrl} />
          <StandardSlider label="Contrast" min={40} max={180} unit="%" value={contrast} onChange={setContrast} disabled={!sourceUrl} />
          <StandardSlider label="Saturation" min={0} max={200} unit="%" value={saturate} onChange={setSaturate} disabled={!sourceUrl} />
        </div>
      </div>

      {/* Right: Canvas Preview & Export */}
      <div className="xl:col-span-7 rounded-[14px] bg-[#08090B] border border-[#24262B] p-6 flex flex-col justify-between gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-mono text-[#D8D8D5] tabular-nums space-y-0.5">
            <p className="text-white font-semibold">
              {origDims
                ? `${origDims.w}×${origDims.h} → ${widthInput}×${heightInput} px`
                : 'No image loaded'}
            </p>
            <p>
              Output: {formatMeta.ext.toUpperCase()}
              {outputBlob ? ` · ${formatBytes(outputBlob.size)}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <NaeroButton
              size="sm"
              variant="secondary"
              disabled={!outputBlob}
              loading={hosting}
              loadingText="Uploading..."
              leftIcon={<HardDrive className="w-3.5 h-3.5" />}
              onClick={() => void handleHostOutput()}
            >
              Save to Media Host
            </NaeroButton>
            <NaeroButton
              size="sm"
              variant="primary"
              disabled={!outputBlob}
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={handleDownload}
            >
              Download {formatMeta.ext.toUpperCase()}
            </NaeroButton>
          </div>
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0];
            if (file && file.type.startsWith('image/')) {
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  loadImageSrc(reader.result, file.name);
                }
              };
              reader.readAsDataURL(file);
            }
          }}
          className={cn(
            'flex-1 min-h-[420px] rounded-[12px] border border-[#24262B] flex items-center justify-center p-4 overflow-hidden',
            'bg-[radial-gradient(#1f1f1f_1px,transparent_1px)] [background-size:16px_16px] bg-[#08090B]'
          )}
        >
          {outputPreviewUrl ? (
            <img
              src={outputPreviewUrl}
              alt="Edited preview"
              className="max-h-[480px] max-w-full object-contain rounded-[6px] shadow-2xl"
            />
          ) : (
            <div className="text-center space-y-3">
              <div className="w-12 h-12 rounded-[12px] border border-[#24262B] bg-[#141518] flex items-center justify-center mx-auto">
                <ImageIcon className="w-5 h-5 text-[#D8D8D5]" />
              </div>
              <div>
                <p className="text-sm font-medium text-white">Drop an image or click Upload Image</p>
                <p className="text-xs text-[#666A73] mt-1">
                  Convert PNG, JPG, WebP, AVIF, ICO and resize to any resolution up to 4096×4096.
                </p>
              </div>
              <NaeroButton size="sm" variant="secondary" onClick={() => fileInputRef.current?.click()}>
                Select Image
              </NaeroButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
