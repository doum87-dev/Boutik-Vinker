import { useEffect, useRef, useState } from "react";

export function BarcodeScanner({ onDetect, onClose }: { onDetect: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState("");

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let stopped = false;
    let stop: (() => void) | undefined;
    void (async () => {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromVideoDevice(undefined, video, (result) => {
          if (stopped || !result) return;
          stopped = true;
          controls.stop();
          onDetect(result.getText());
        });
        stop = () => controls.stop();
        if (stopped) controls.stop();
      } catch {
        if (!stopped) setError("Caméra indisponible. Autorisez l'accès, ou saisissez le code.");
      }
    })();
    return () => {
      stopped = true;
      stop?.();
    };
  }, [onDetect]);

  return (
    <div className="modal-back" role="presentation" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="scan-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="scan-title">Scanner un code</h2>
        <p className="lede">Tenez le code-barres dans le cadre. La lampe du téléphone aide quand la boutique est sombre.</p>
        <div className="video-wrap">
          <video ref={videoRef} muted playsInline />
        </div>
        {error && <p className="alert" role="alert">{error}</p>}
        <label className="field">
          <span>Saisir le code</span>
          <input value={manual} onChange={(event) => setManual(event.target.value)} inputMode="numeric" autoComplete="off" />
        </label>
        <div className="actions">
          <button type="button" className="primary" onClick={() => manual.trim() && onDetect(manual.trim())}>Valider le code</button>
          <button type="button" className="text-btn" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  );
}
