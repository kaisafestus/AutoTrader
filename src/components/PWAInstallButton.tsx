import React, { useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  hostedUrl?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ hostedUrl }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const resolvedUrl =
    hostedUrl || (typeof window !== 'undefined' ? window.location.origin : '');

  const handleCopy = () => {
    if (!resolvedUrl) return;
    navigator.clipboard?.writeText(resolvedUrl).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 bg-[#0F1612] hover:bg-[#16221B] border border-[#243329] hover:border-[#00C853] text-white text-xs font-black rounded-md transition-colors whitespace-nowrap shrink-0"
        title="Install NeoTrades on Android or package as a hosted .apk"
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 text-[#00C853]" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-[#00C853]" />
        )}
        <span className="hidden sm:inline">
          {isInstallable ? 'Install App' : isIOS ? 'Install on iOS' : 'Android APK'}
        </span>
        <span className="sm:hidden">{isInstallable ? 'Install' : 'APK'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md bg-[#0B100D] border border-[#1E2A22] rounded-lg p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#1A241E]">
              <div>
                <h3 className="text-base font-black text-white">
                  {isIOS ? 'Install NeoTrades on iPhone / iPad' : 'Install NeoTrades on Android (.apk / App)'}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Hosted directly from your live NeoTrades server.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-zinc-400 hover:text-white"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-xs text-zinc-300 leading-relaxed list-decimal list-inside">
                <li>
                  Open this hosted URL in <strong className="text-white">Safari</strong>.
                </li>
                <li>
                  Tap the <strong className="text-white">Share</strong> button in the Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-zinc-300 leading-relaxed">
                <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 space-y-1.5">
                  <p className="font-black text-[#00C853]">
                    Option 1 — Instant Android App (Chrome WebAPK)
                  </p>
                  <p>
                    Open the hosted URL below in <strong className="text-white">Google Chrome</strong> on your phone, tap the <strong className="text-white">⋮ menu → Install app</strong> (or tap <strong className="text-white">Install App</strong>). Chrome installs it onto your Android app drawer with zero sideloading.
                  </p>
                </div>

                <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 space-y-1.5">
                  <p className="font-black text-[#00C853]">
                    Option 2 — Downloadable Hosted .APK File
                  </p>
                  <p>
                    Copy the hosted URL below, open <strong className="text-white">pwabuilder.com</strong>, paste the URL, choose <strong className="text-white">Package for Stores → Android</strong>, and download your hosted <strong className="text-white">.apk</strong>. Any updates pushed here automatically appear inside the APK.
                  </p>
                </div>
              </div>
            )}

            {resolvedUrl && (
              <div className="bg-[#050706] border border-[#1A241E] rounded-md p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-zinc-400 uppercase tracking-wider">
                    Hosted App URL
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 text-xs font-black text-[#00C853] hover:underline"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy URL'}
                  </button>
                </div>
                <p className="font-mono text-[11px] text-zinc-200 break-all">{resolvedUrl}</p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 bg-[#00C853] hover:bg-[#16A34A] text-black text-xs font-black rounded-md transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};
