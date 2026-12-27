import { ArrowRight, Lock, Radio, Cloud, Move } from 'lucide-react';
import { BrandMark } from './DeviceIcon';

interface WelcomeAuthViewProps {
  onSignIn: () => void;
  signingIn: boolean;
  error: string | null;
}

export function WelcomeAuthView({ onSignIn, signingIn, error }: WelcomeAuthViewProps) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-6 py-6 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 shrink-0">
          <BrandMark className="w-7 h-7" />
          <span className="text-lg font-semibold tracking-tight whitespace-nowrap shrink-0">
            Sharing Caring
          </span>
        </div>
        <button
          type="button"
          onClick={onSignIn}
          disabled={signingIn}
          className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {signingIn ? 'Signing in...' : 'Sign in'}
        </button>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-8 lg:py-14 flex items-center">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch w-full">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-teal-700 dark:text-teal-400 tracking-wide mb-3">
              End-to-end encrypted sharing · AES-256-GCM · ECDH P-256
            </p>
            <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.1] text-balance mb-5">
              Share anything nearby. Keep it permanently.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl mb-8">
              Send files, text, audio, video, location, and photos directly to any open device around you. Paired devices auto-download immediately when open, or hold items safely in your permanent Receiving Cloud until you return.
            </p>

            <div className="flex flex-wrap items-center gap-4 mb-10">
              <button
                type="button"
                onClick={onSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                {signingIn ? 'Connecting account...' : 'Continue with Google'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Zero-knowledge keys stay on your device
              </span>
            </div>

            {error && (
              <div className="mb-8 px-4 py-3 text-sm text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-lg">
                {error}
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5 pt-6 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-start gap-3">
                <Radio className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-1 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Nearby Discovery
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Tap any open device near you to send immediately with live relay.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Cloud className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-1 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Two Unlimited Clouds
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Permanent Receiving Cloud and Preserve Cloud, both shareable.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Lock className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-1 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Paired Auto-Download
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Downloads automatically when open; queues in Receiving Cloud if closed.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Move className="w-4 h-4 text-teal-700 dark:text-teal-400 mt-1 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Drag & Drop Everywhere
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    Move items between clouds, drop onto devices, or share in one motion.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 flex items-stretch">
            <div className="w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-slate-200 to-teal-100 dark:from-slate-800 dark:to-slate-900 min-h-[280px]">
              <img
                src="/src/assets/images/sharing_caring_hero_1798410277632.jpg"
                alt="Laptop, smartphone, and tablet arranged together for Sharing Caring encrypted sync"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
