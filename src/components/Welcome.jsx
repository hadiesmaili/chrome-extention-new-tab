import { useState } from "react";
import { useStore } from "../store";
import { Button, Icons, Input } from "./ui";

/**
 * First-run introduction. Shown once: `settings.onboarded` flips to true on
 * dismissal and the modal never renders again.
 *
 * It has one job beyond collecting a display name — earning trust. The honest
 * selling point is that nothing leaves the machine, and the honest catch is
 * that local-only data dies with the browser profile, so the export is framed
 * as the thing that protects the user's own work rather than as a feature.
 */
export default function Welcome() {
  const { state, setSettings } = useStore();
  // 'DV' is the seed placeholder, not something the user chose — start empty
  // so the field reads as a question rather than a pre-filled answer.
  const seeded = state.settings.displayName;
  const [name, setName] = useState(seeded && seeded !== "DV" ? seeded : "");

  if (state.settings.onboarded) return null;

  const finish = () => {
    setSettings({
      displayName: name.trim().slice(0, 24) || "DV",
      onboarded: true,
    });
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="glass-card rounded-3xl shadow-bento w-full max-w-lg fade-in overflow-hidden">
        <div className="px-6 pt-6 pb-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-emerald-600 flex items-center justify-center text-white shadow-lg shadow-emerald-950/40">
              <Icons.logo className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-black text-fg">
                به DevTab خوش آمدید
              </h2>
              <p className="text-xs text-fgMuted">
                تب جدید مرورگر، حالا متعلق به خودتان
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <Row icon="🔒" title="هیچ داده‌ای از دستگاه شما خارج نمی‌شود">
              نه حسابی در کار است، نه سروری. تسک‌ها، نشانک‌ها و گفت‌وگوهایتان
              فقط در حافظهٔ همین مرورگر ذخیره می‌شوند و گفت‌وگوهای هوش لوکال
              رمزنگاری‌شده نگهداری می‌شوند.
            </Row>
            <Row icon="💾" title="پس پشتیبان گرفتن با خودتان است">
              چون چیزی روی ابر نیست، اگر پروفایل کروم را پاک کنید داده‌ها هم
              می‌روند. از بخش تنظیمات یک فایل خروجی بگیرید؛ با رمز عبور شما
              رمزنگاری می‌شود و هر وقت خواستید همان‌جا بازیابی‌اش کنید.
            </Row>
          </div>

          <div className="pt-1">
            <label className="block text-xs text-fgMuted mb-1.5">
              شما را چه صدا کنیم؟
            </label>
            <Input
              autoFocus
              value={name}
              maxLength={24}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && finish()}
              placeholder="مثلاً: هادی"
            />
            <p className="text-[11px] text-fgSubtle mt-1.5">
              فقط برای سلام صفحهٔ اصلی — بعداً از تنظیمات قابل تغییر است.
            </p>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-borderDark/60 flex items-center justify-end gap-3">
          {/* <span className="text-[11px] text-fgSubtle">
            نسخهٔ ۲.۴.۰ • ۱۰۰٪ پردازش محلی
          </span> */}
          <Button variant="primary" className="px-6 py-2.5" onClick={finish}>
            شروع کنیم
            <Icons.arrow className="w-4 h-4 " />
          </Button>
        </div>
      </div>
    </div>
  );
}

const Row = ({ icon, title, children }) => (
  <div className="flex items-start gap-3 bg-canvas border border-borderDark rounded-2xl px-3.5 py-3">
    <span className="text-base leading-none mt-0.5 shrink-0">{icon}</span>
    <div className="min-w-0">
      <p className="text-xs font-bold text-fgBody">{title}</p>
      <p className="text-[11px] text-fgMuted leading-relaxed mt-1">
        {children}
      </p>
    </div>
  </div>
);
