"use client";

import { Check, Copy, Download } from "lucide-react";
import { useRef, useState, useEffect } from "react";

export function InstallActions({ code, downloadUrl, fileName = "pocket-desk.js", copyLabel = "Copy widget script", note = "One script. All four cards. No account to create." }:
  { code: string; downloadUrl: string; fileName?: string; copyLabel?: string; note?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (resetTimer.current) clearTimeout(resetTimer.current); }, []);

  async function copyScript() {
    if (resetTimer.current) clearTimeout(resetTimer.current);
    try {
      await navigator.clipboard.writeText(code);
      setState("copied");
      resetTimer.current = setTimeout(() => setState("idle"), 3500);
    } catch {
      setState("error");
    }
  }

  return (
    <div className="install-actions-wrap">
      <div className="install-actions">
        <button className="button button-primary" onClick={copyScript}>{state === "copied" ? <Check /> : <Copy />}{state === "copied" ? "Script copied" : copyLabel}</button>
        <a className="button button-secondary" href={downloadUrl} download={fileName}><Download />Download .js</a>
      </div>
      <p className={state === "error" ? "copy-status copy-error" : "copy-status"} role="status">{state === "copied" ? "Ready to paste into a new script in Scriptable." : state === "error" ? "Clipboard access was blocked. Download the file, or copy it from View source below." : note}</p>
    </div>
  );
}
