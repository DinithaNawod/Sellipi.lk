import { useSiteContent } from '../context/SiteContentContext';
import { useState, useRef, useEffect, useCallback } from 'react';
import {
  ImagePlus,
  Languages,
  ScanText,
  X,
  Copy,
  Check,
  Loader2,
  Info,
  AlertCircle,
  Cpu,
  RefreshCw,
  Camera,
  SwitchCamera,
  Aperture,
  ShieldAlert,
} from 'lucide-react';
import { translateImageFile, translateDetectedText, getApiErrorMessage } from '../services/api';
import type { ImageTranslateResult, OcrEngineMode } from '../services/api';
import { SCRIPT_TYPES } from '../utils/formatters';

const accepted = ['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'image/bmp'];

export default function TranslatePage() {
  const { t } = useSiteContent();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [script, setScript] = useState('');
  const [ocrEngine, setOcrEngine] = useState<OcrEngineMode>('auto');
  const [result, setResult] = useState<ImageTranslateResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState('');

  // Camera scanner state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cropToGuide, setCropToGuide] = useState(true);

  const fileInput = useRef<HTMLInputElement>(null);
  const nativeCameraInput = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requestIdRef = useRef(0);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCamera();
      setError('');

      if (!navigator.mediaDevices?.getUserMedia) {
        setError(t('Camera access is not supported in this browser. Please upload an image instead.'));
        setCameraOpen(false);
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available webcam if facingMode constraint fails
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError(t('Camera permission was denied. Allow camera access in your browser settings and try again.'));
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setError(t('No camera was found on this device.'));
        } else {
          setError(t('Unable to start the camera. Close other apps using the camera and try again.'));
        }
        setCameraOpen(false);
      }
    },
    [stopCamera, t]
  );

  useEffect(() => {
    if (cameraOpen) {
      void startCamera(facingMode);
    } else {
      stopCamera();
    }
  }, [cameraOpen, facingMode, startCamera, stopCamera]);

  function openCamera() {
    if (loading) return;
    setError('');
    setResult(null);
    // On iPhone/mobile over plain HTTP Wi-Fi (non-HTTPS), Safari hides getUserMedia.
    // Automatically open the device's native rear camera instead of showing an error!
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      nativeCameraInput.current?.click();
      return;
    }
    setCameraOpen(true);
  }

  async function handleNativeCameraCapture(next?: File) {
    if (!next || loading) return;
    if (next.size > 10 * 1024 * 1024) {
      setError('Image is larger than 10 MB. Please choose a smaller file.');
      return;
    }
    requestIdRef.current++;
    setFile(next);
    setPreview(URL.createObjectURL(next));
    setResult(null);
    setTranslating(false);
    setError('');
    await runRecognitionForFile(next, script, ocrEngine);
  }

  function closeCamera() {
    setCameraOpen(false);
    stopCamera();
  }

  function toggleFacingMode() {
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  }

  function selectFile(next?: File) {
    if (!next || loading) return;
    if (!accepted.includes(next.type)) { setError('Unsupported file type. Use JPG, PNG, WebP, TIFF or BMP.'); return; }
    if (next.size > 10 * 1024 * 1024) { setError('Image is larger than 10 MB. Please choose a smaller file.'); return; }
    requestIdRef.current++;
    setFile(next);
    setPreview(URL.createObjectURL(next));
    setResult(null);
    setTranslating(false);
    setError('');
  }

  function reset() {
    requestIdRef.current++;
    stopCamera();
    setCameraOpen(false);
    setFile(null);
    setPreview('');
    setResult(null);
    setTranslating(false);
    setError('');
    setScript('');
    setOcrEngine('auto');
    if (fileInput.current) fileInput.current.value = '';
  }

  async function fetchGeminiTranslation(text: string, scriptHint: string, reqId: number) {
    setTranslating(true);
    try {
      const { translation } = await translateDetectedText(text, scriptHint);
      if (requestIdRef.current !== reqId) return;
      setResult((prev) => (prev ? { ...prev, translation, translationError: '' } : prev));
    } catch (err) {
      if (requestIdRef.current !== reqId) return;
      const msg = getApiErrorMessage(err, 'Translation failed. Click Retry to try again.');
      setResult((prev) => (prev ? { ...prev, translationError: msg } : prev));
    } finally {
      if (requestIdRef.current === reqId) setTranslating(false);
    }
  }

  async function runRecognitionForFile(targetFile: File, scriptValue: string, engineValue: OcrEngineMode) {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setTranslating(false);
    setError('');
    setResult(null);
    try {
      // Step 1: Fast image enhancement + Brahmi ONNX / OCR (~1s) — display immediately
      const ocrData = await translateImageFile(targetFile, scriptValue, engineValue, true);
      if (requestIdRef.current !== reqId) return;
      setResult(ocrData);
      setLoading(false);

      // Step 2: Load Gemini translation asynchronously in the background when needed
      if (!ocrData.translation && ocrData.text.trim()) {
        const scriptHint = scriptValue || (ocrData.ocrEngine === 'brahmi-onnx' ? 'Early Brahmi' : '');
        void fetchGeminiTranslation(ocrData.text, scriptHint, reqId);
      }
    } catch (err) {
      if (requestIdRef.current === reqId) {
        setError(getApiErrorMessage(err, 'Unable to process the image. Please try again.'));
        setLoading(false);
      }
    }
  }

  async function translate() {
    if (!file || loading) return;
    await runRecognitionForFile(file, script, ocrEngine);
  }

  async function captureAndScan() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;

    // Crop to centered scan guide box (70% width x 65% height) when enabled, else full frame
    const sx = cropToGuide ? Math.round(vw * 0.15) : 0;
    const sy = cropToGuide ? Math.round(vh * 0.175) : 0;
    const sw = cropToGuide ? Math.round(vw * 0.7) : vw;
    const sh = cropToGuide ? Math.round(vh * 0.65) : vh;

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!blob) {
      setError('Failed to capture image from camera.');
      return;
    }

    const capturedFile = new File([blob], `camera-scan-${Date.now()}.png`, { type: 'image/png' });
    closeCamera();
    setFile(capturedFile);
    setPreview(URL.createObjectURL(capturedFile));
    // Immediately run Brahmi AI / OCR recognition right after scanning
    await runRecognitionForFile(capturedFile, script, ocrEngine);
  }

  async function copy(text: string, section: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(section);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(''), 1500);
    } catch {
      setError('Clipboard access is unavailable. Select the text and copy it manually.');
    }
  }

  return (
    <main className="translate-page">
      <section className="translate-hero">
        <h1>{t('Translate an Inscription')}</h1>
      </section>
      <div className="translate-content content-width">
        <div className="upload-panel">
          <input
            ref={fileInput}
            type="file"
            accept={accepted.join(',')}
            onChange={(event) => selectFile(event.target.files?.[0])}
            className="sr-only"
            aria-label="Choose an inscription photograph"
          />
          <input
            ref={nativeCameraInput}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => {
              const captured = event.target.files?.[0];
              event.target.value = '';
              void handleNativeCameraCapture(captured);
            }}
            className="sr-only"
            aria-label="Take a photo with phone camera"
          />

          {cameraOpen ? (
            <div className="camera-scanner">
              <div className="camera-header">
                <div>
                  <h2><Camera />{t('Scan Character with Camera')}</h2>
                  <p>{t('Center the Brahmi character or inscription inside the frame and click Scan')}</p>
                </div>
                <button type="button" className="camera-close-btn" onClick={closeCamera}>
                  <X />{t('Close')}
                </button>
              </div>

              <div className="camera-viewport">
                <video ref={videoRef} autoPlay playsInline muted />
                {cropToGuide && (
                  <div className="camera-guide-overlay" aria-hidden="true">
                    <div className="camera-guide-box">
                      <span className="guide-corner tl" />
                      <span className="guide-corner tr" />
                      <span className="guide-corner bl" />
                      <span className="guide-corner br" />
                    </div>
                  </div>
                )}
                {!cameraReady && (
                  <div className="camera-loading">
                    <Loader2 className="animate-spin" />
                    <span>{t('Starting camera…')}</span>
                  </div>
                )}
              </div>

              <div className="camera-controls">
                <label className="camera-crop-toggle">
                  <input
                    type="checkbox"
                    checked={cropToGuide}
                    onChange={(e) => setCropToGuide(e.target.checked)}
                  />
                  <span>{t('Scan inside guide box')}</span>
                </label>

                <div className="camera-actions">
                  <button
                    type="button"
                    className="secondary-button camera-switch-btn"
                    onClick={toggleFacingMode}
                    disabled={!cameraReady}
                  >
                    <SwitchCamera />{t('Switch Camera')}
                  </button>
                  <button
                    type="button"
                    className="primary-button camera-capture-btn"
                    onClick={captureAndScan}
                    disabled={!cameraReady}
                  >
                    <Aperture />{t('Scan & Recognize')}
                  </button>
                </div>
              </div>
            </div>
          ) : !preview ? (
            <div className="upload-entry-grid">
              <button
                type="button"
                className={`upload-dropzone ${dragging ? 'dragging' : ''}`}
                onClick={() => fileInput.current?.click()}
                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  selectFile(event.dataTransfer.files?.[0]);
                }}
              >
                <ImagePlus />
                <span>{t('Drag & drop an image here, or click to browse')}</span>
                <small>{t('JPG, PNG, WebP, TIFF or BMP - up to 10 MB')}</small>
              </button>

              <button type="button" className="camera-launch-card" onClick={openCamera}>
                <Camera />
                <span>{t('Scan with Camera')}</span>
                <small>{t('Open webcam or phone camera to scan a Brahmi character live')}</small>
              </button>
            </div>
          ) : (
            <div className="selected-upload">
              <img src={preview} alt={t('Selected inscription')} />
              <div className="selected-upload-details">
                <div className="upload-file-row">
                  <div>
                    <h2>{file?.name}</h2>
                    <p>{((file?.size ?? 0) / 1024 / 1024).toFixed(1)} {t('MB')}</p>
                  </div>
                  <div className="upload-file-actions">
                    <button type="button" disabled={loading} onClick={openCamera}>
                      <Camera />{t('Rescan')}
                    </button>
                    <button type="button" disabled={loading} onClick={reset}>
                      <X />{t('Remove')}
                    </button>
                  </div>
                </div>

                <label htmlFor="script-type">
                  {t('SCRIPT TYPE')}<span>{t('(optional - improves translation)')}</span>
                </label>
                <select
                  id="script-type"
                  value={script}
                  disabled={loading}
                  onChange={(event) => setScript(event.target.value)}
                >
                  <option value="">{t('Auto / Unknown')}</option>
                  {SCRIPT_TYPES.map((type) => <option key={type}>{type}</option>)}
                </select>

                <label htmlFor="ocr-engine" style={{ marginTop: 12 }}>
                  {t('OCR ENGINE')}
                </label>
                <select
                  id="ocr-engine"
                  value={ocrEngine}
                  disabled={loading}
                  onChange={(event) => setOcrEngine(event.target.value as OcrEngineMode)}
                >
                  <option value="auto">{t('Auto (Brahmi AI + Standard OCR)')}</option>
                  <option value="brahmi">{t('Brahmi AI Model (ONNX)')}</option>
                  <option value="tesseract">{t('Standard OCR (Tesseract)')}</option>
                </select>

                <button className="primary-button translate-button" disabled={loading} onClick={translate}>
                  {loading ? <Loader2 className="animate-spin" /> : <Languages />}
                  {loading ? 'Reading characters…' : t('Translate Inscription')}
                </button>
                {loading && (
                  <p className="processing-status" role="status">
                    {t('Enhancing image, reading text and translating. This may take a moment.')}
                  </p>
                )}
              </div>
            </div>
          )}
          {error && <p className="inline-alert" role="alert"><AlertCircle />{error}</p>}
          <p className="translate-disclaimer" role="note">
            <ShieldAlert />
            <span>
              <strong>{t('Disclaimer')}:</strong>{' '}
              {t('Automated character recognition and translation are provided for educational and preliminary research assistance only. Weathered stone, lighting, or uncommon script variants may affect accuracy — please verify readings against published epigraphic sources or consult an epigraphist.')}
            </span>
          </p>
        </div>

        {result && (
          <div className="translation-results" aria-live="polite">
            <div className="comparison-images">
              {[
                { url: result.imageUrl, caption: 'Original' },
                { url: result.imageProcessedUrl, caption: 'Enhanced for OCR' },
              ].map((item) => (
                <figure key={item.caption}>
                  <img src={item.url} alt={item.caption} />
                  <figcaption>{item.caption}</figcaption>
                </figure>
              ))}
            </div>

            <section className="detected-text">
              <div className="result-heading">
                <h2><ScanText />{t('Detected Text')}</h2>
                <div>
                  {result.ocrEngine && (
                    <span className={`ocr-engine-badge ${result.ocrEngine === 'brahmi-onnx' ? 'brahmi' : ''}`}>
                      <Cpu />
                      {result.ocrEngine === 'brahmi-onnx'
                        ? t('Brahmi AI (ONNX)')
                        : t('Standard OCR (Tesseract)')}
                    </span>
                  )}
                  <span className={`confidence ${result.confidence < 40 ? 'low' : result.confidence < 70 ? 'medium' : ''}`}>
                    {result.confidence}{t('% Confidence')}
                  </span>
                  {result.text && (
                    <button onClick={() => copy(result.text, 'text')}>
                      {copied === 'text' ? <Check /> : <Copy />}
                      {copied === 'text' ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>
              </div>

              <pre>{result.text || 'No text could be read from this image.'}</pre>

              {result.phoneticText && (
                <p className="brahmi-phonetic-line">
                  <strong>{t('Phonetic Reading')}:</strong> {result.phoneticText}
                </p>
              )}

              {result.glyphs && result.glyphs.length > 0 && (
                <div className="brahmi-glyphs-panel">
                  <h3>{t('Detected Brahmi Characters')} ({result.glyphs.length})</h3>
                  <div className="brahmi-glyph-strip">
                    {result.glyphs.map((glyph, idx) => (
                      <div
                        key={`${glyph.folder}-${idx}`}
                        className="brahmi-glyph-chip"
                        title={glyph.top3
                          .map((c, rank) => `#${rank + 1} ${c.folder} (${c.confidence}%)`)
                          .join(' • ')}
                      >
                        <span className="brahmi-glyph-char">{glyph.sinhala}</span>
                        <span className="brahmi-glyph-phonetic">{glyph.phonetic}</span>
                        <span className="brahmi-glyph-conf">{Math.round(glyph.confidence)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {result.confidence < 70 && (
                <p className="confidence-hint">
                  <Info fill="currentColor" />
                  {t('Low confidence is common with weathered stone. Try a sharper, well-lit, straight-on photo for better results.')}
                </p>
              )}
            </section>

            <section className="translated-text">
              <div className="result-heading">
                <h2><Languages />{t('Translation')}</h2>
                <div>
                  {!translating && result.translationError && result.text.trim() && (
                    <button
                      onClick={() =>
                        fetchGeminiTranslation(
                          result.text,
                          script || (result.ocrEngine === 'brahmi-onnx' ? 'Early Brahmi' : ''),
                          requestIdRef.current
                        )
                      }
                    >
                      <RefreshCw />
                      {t('Retry Translation')}
                    </button>
                  )}
                  {result.translation && (
                    <button onClick={() => copy(result.translation, 'translation')}>
                      {copied === 'translation' ? <Check /> : <Copy />}
                      {copied === 'translation' ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>
              </div>
              <div className="translation-copy">
                {translating ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                    <Loader2 className="animate-spin" style={{ width: 18, height: 18 }} />
                    {t('Translating with Gemini AI… This may take a few seconds.')}
                  </span>
                ) : (
                  result.translation || result.translationError || 'Translation is unavailable for this text.'
                )}
              </div>
            </section>

            <p className="translate-disclaimer results-disclaimer" role="note">
              <ShieldAlert />
              <span>
                <strong>{t('Disclaimer')}:</strong>{' '}
                {t('The detected text and translation above are automated approximations and may contain inaccuracies. Always cross-check historical readings with verified archaeological records before academic citation.')}
              </span>
            </p>

            <button className="secondary-button translate-another" onClick={reset}>
              <ImagePlus />{t('Translate Another Image')}
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
