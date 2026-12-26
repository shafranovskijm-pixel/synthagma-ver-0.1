import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ADMIN_THEMES, getStoredThemeId } from "@/constants/admin-themes";
import { useThemeEnforcement } from "@/hooks/useThemeEnforcement";
import { getOrganizationCoverPresentation } from "@/lib/organization/branding";
import { isSharedThemeEnforced } from "@/lib/themePreferences";
import { proxiedAssetUrl } from "@/utils/proxyFetch";
import "./WorkspaceHero.css";

type Props = {
  eyebrow: string;
  title: string;
  description?: string;
  children?: ReactNode;
  workspaceKey: string;
  coverUrl?: string | null;
  coverPosition?: string;
  coverFit?: "cover" | "contain";
};

const brand = { id: "brand", label: "Фирменный фон", url: "", position: "center" };
const themes = ADMIN_THEMES.map(({ id, label, bannerUrl, bannerPosition }) => ({
  id, label, url: bannerUrl, position: bannerPosition,
}));

const wave = (
  <svg className="ws-hero-wave" viewBox="0 0 530 245" fill="none" stroke="#52eff9" strokeWidth=".92"
    preserveAspectRatio="none" aria-hidden="true">
    {Array.from({ length: 41 }, (_, k) => {
      const t = k / 40;
      const d = ["M-50", 222 - t * 101, "C 112", 313 - 345 * t, 94 + t * 92, -180 + 530 * t,
        266, 88 + 104 * t, "S 407", -108 + 360 * t, 620, 95 - 146 * t].join(" ");
      return <path key={k} d={d} strokeOpacity={.25 + .58 * Math.sin(t * 5) ** 2} />;
    })}
  </svg>
);

function readTheme() {
  try { return getStoredThemeId(); }
  catch { return null; }
}

export function WorkspaceHero(props: Props) {
  // Reset the local fallback as well as the storage key on a centre or account switch.
  return <HeroContent key={props.workspaceKey} {...props} />;
}

function HeroContent({ workspaceKey, eyebrow, title, description, children, coverUrl, coverPosition, coverFit }: Props) {
  const enforced = useThemeEnforcement();
  const storageKey = workspaceKey && workspaceKey + ":hero";
  const [selected, setSelected] = useState(() => {
    try { return storageKey ? localStorage.getItem(storageKey) : null; }
    catch { return null; }
  });
  const [theme, setTheme] = useState(readTheme);
  const [failedUrl, setFailedUrl] = useState("");
  const start = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const sync = () => setTheme(readTheme());
    window.addEventListener("visual-theme-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("visual-theme-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const presentation = getOrganizationCoverPresentation(coverPosition);
  const cover = coverUrl ? {
    id: "cover", label: "Обложка организации", url: proxiedAssetUrl(coverUrl),
    position: coverPosition?.startsWith("center ") ? coverPosition : presentation.position,
  } : null;
  const fixed = cover ? [cover, brand] : [brand];
  const options = [...fixed, ...themes];
  const current = options.find((item) => !enforced && item.id === selected)
    ?? cover ?? themes.find((item) => item.id === theme) ?? brand;
  const index = options.indexOf(current);
  // Keep the two reset targets reachable even on narrow screens.
  const first = Math.max(0, Math.min(index - fixed.length - 1, themes.length - 3));
  const dots = [...fixed, ...themes.slice(first, first + 3)];
  const canChoose = !!storageKey && !enforced;
  const select = (id: string) => {
    if (!canChoose || isSharedThemeEnforced()) return;
    setSelected(id);
    setFailedUrl("");
    try { localStorage.setItem(storageKey, id); }
    catch { /* Local choice lasts while the panel is open. */ }
  };
  const step = (by: number) => select(options[(index + by + options.length) % options.length].id);

  return (
    <section className="ws-hero" data-workspace-hero="" aria-label={eyebrow}
      onTouchStart={(event) => {
        start.current = null;
        if (!canChoose || event.touches.length !== 1 ||
          (event.target instanceof Element && event.target.closest("button,a,input,select,textarea,[data-hero-action]"))) return;
        const { clientX: x, clientY: y } = event.touches[0];
        start.current = { x, y };
      }}
      onTouchCancel={() => { start.current = null; }}
      onTouchEnd={(event) => {
        const from = start.current;
        start.current = null;
        if (!from || event.touches.length || !event.changedTouches.length) return;
        const { clientX, clientY } = event.changedTouches[0];
        const dx = clientX - from.x;
        if (Math.abs(dx) > Math.max(50, Math.abs(clientY - from.y))) step(dx < 0 ? 1 : -1);
      }}>
      {current.url && current.url !== failedUrl ? (
        <div className="ws-hero-photo">
          <img key={current.url} alt="" draggable={false} src={current.url}
            style={{ objectPosition: current.position, objectFit: current === cover ? coverFit ?? presentation.fit : "cover" }}
            onError={() => setFailedUrl(current.url)} />
        </div>
      ) : wave}
      <div className="ws-hero-text">
        <div className="ws-hero-eyebrow">{eyebrow}</div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {(children || canChoose) && (
        <div className="ws-hero-footer">
          {children && <div className="ws-hero-action">{children}</div>}
          {canChoose && (
            <div className="ws-hero-controls" role="group" aria-label="Фон главного экрана">
              <button type="button" aria-label="Предыдущий фон" onClick={() => step(-1)}><ChevronLeft aria-hidden /></button>
              {dots.map((item) => (
                <button key={item.id} type="button" aria-label={item.label} title={item.label}
                  aria-pressed={current === item} onClick={() => select(item.id)} />
              ))}
              <button type="button" aria-label="Следующий фон" onClick={() => step(1)}><ChevronRight aria-hidden /></button>
              <span className="sr-only" aria-live="polite">{current.label}, {index + 1} из {options.length}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
