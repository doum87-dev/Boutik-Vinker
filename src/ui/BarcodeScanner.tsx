import { useEffect, useRef, useState } from "react";

type TorchCaps = MediaTrackCapabilities & { torch?: boolean };

function cameraMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return "La caméra exige une connexion sécurisée (https). Saisissez le code.";
  }
  if (name === "NotAllowedError" || name === "SecurityError") return "Accès à la caméra refusé. Autorisez-le dans le navigateur, ou saisissez le code.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Aucune caméra trouvée. Saisissez le code.";
  if (name === "NotReadableError") return "La caméra est utilisée par une autre application. Fermez-la, ou saisissez le code.";
  return "Caméra indisponible. Autorisez l'accès, ou saisissez le code.";
}

export function BarcodeScanner({ onDetect, onClose }: { onDetect: (code: string) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const detectRef = useRef(onDetect);
  detectRef.current = onDetect; // le parent recrée onDetect à chaque rendu : ne pas relancer la caméra
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [torch, setTorch] = useState<boolean | null>(null); // null = non supportée

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let stopped = false;
    let stop: (() => void) | undefined;
    void (async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error("insecure");
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 100 });
        const constraints: MediaStreamConstraints = {
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        };
        const controls = await reader.decodeFromConstraints(constraints, video, (result) => {
          if (stopped || !result) return;
          stopped = true;
          controls.stop();
          navigator.vibrate?.(60);
          detectRef.current(result.getText().trim());
        });
        stop = () => controls.stop();
        if (stopped) {
          controls.stop();
          return;
        }
        const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0] as MediaStreamTrack | undefined;
        if ((track?.getCapabilities?.() as TorchCaps | undefined)?.torch) setTorch(false);
      } catch (cause) {
        if (!stopped) setError(cameraMessage(cause));
      }
    })();
    return () => {
      stopped = true;
      stop?.();
    };
  }, []);

  async function toggleTorch() {
    const track = (videoRef.current?.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      setTorch(null);
    }
  }

  function submitManual() {
    const code = manual.trim();
    if (code) detectRef.current(code);
  }

  return (
    <div className="modal-back" role="presentation" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="scan-title" onClick={(event) => event.stopPropagation()}>
        <h2 id="scan-title">Scanner un code</h2>
        {!error && (
          <div className="video-wrap">
            <video ref={videoRef} muted playsInline autoPlay />
            <i className="scan-frame" aria-hidden="true" />
            {torch !== null && (
              <button type="button" className="torch-btn" aria-pressed={torch} onClick={() => void toggleTorch()}>
                {torch ? "Éteindre la lampe" : "Lampe"}
              </button>
            )}
          </div>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
        <form onSubmit={(event) => { event.preventDefault(); submitManual(); }}>
          <label className="field">
            <span>Saisir le code</span>
            <input value={manual} onChange={(event) => setManual(event.target.value)} inputMode="numeric" autoComplete="off" enterKeyHint="done" />
          </label>
          <div className="actions">
            <button type="submit" className="primary" disabled={!manual.trim()}>Valider le code</button>
            <button type="button" className="text-btn" onClick={onClose}>Fermer</button>
          </div>
        </form>
      </div>
    </div>
  );
}
