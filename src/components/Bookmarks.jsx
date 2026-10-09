import { useCallback, useEffect, useState } from "react";
import {
  closeTab,
  faviconUrl,
  focusTab,
  hasPermission,
  isExtension,
  listBookmarks,
  listOpenTabs,
  listTopSites,
  openUrl,
  requestPermission,
} from "../lib/browser";
import { toFa } from "../lib/datetime";
import { nanoId } from "../lib/tools";
import { useStore } from "../store";
import {
  accent,
  Button,
  Card,
  CardHead,
  Field,
  Icons,
  Input,
  Modal,
  Select,
  useToast,
} from "./ui";

const num = (v, fa) => (fa ? toFa(v) : String(v));

const normalizeUrl = (url) => {
  const value = url.trim();
  if (!value) return "";
  return /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
};

const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/* --------------------------------------------------- live browser panels -- */

function LivePanel({ title, accentName, permission, emptyHint, load, render }) {
  const [granted, setGranted] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const a = accent(accentName);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await load());
    } finally {
      setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    hasPermission({ permissions: [permission] }).then((ok) => {
      setGranted(ok);
      if (ok) refresh();
    });
  }, [permission, refresh]);

  const grant = async () => {
    const ok = await requestPermission({ permissions: [permission] });
    setGranted(ok);
    if (ok) refresh();
  };

  return (
    <div className="bg-canvas border border-borderDark rounded-2xl p-4 space-y-3 flex flex-col">
      <div className="flex items-center justify-between pb-2 border-b border-borderDark/70">
        <span
          className={`text-xs font-bold flex items-center gap-1.5 ${a.text}`}
        >
          <span className={`w-2 h-2 rounded-full ${a.dot}`} />
          {title}
        </span>
        {granted ? (
          <button
            type="button"
            onClick={refresh}
            className="text-fgSubtle hover:text-fg transition"
            title="بازخوانی"
          >
            <Icons.refresh
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
            />
          </button>
        ) : (
          <span className="text-[10px] text-fgSubtle font-mono">قفل</span>
        )}
      </div>

      {!granted ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-6">
          <Icons.lock className="w-5 h-5 text-fgSubtle" />
          <p className="text-[11px] text-fgSubtle leading-relaxed">
            {emptyHint}
          </p>
          <Button
            className="px-3 py-1.5"
            onClick={grant}
            disabled={!isExtension}
          >
            اجازه دسترسی
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="text-[11px] text-fgSubtle text-center py-6">
          موردی یافت نشد.
        </p>
      ) : (
        <div className="space-y-2 overflow-y-auto max-h-80 pl-1">
          {items.map(render)}
        </div>
      )}
    </div>
  );
}

const LinkRow = ({ url, title, subtitle, onClick, onRemove, removeTitle }) => (
  <div className="group relative">
    <button
      type="button"
      onClick={onClick ?? (() => openUrl(url))}
      className="w-full text-right p-2.5 rounded-xl bg-surface hover:bg-elevated border border-borderDark transition flex items-center gap-2.5"
    >
      <img
        src={faviconUrl(url, 32)}
        alt=""
        width={16}
        height={16}
        className="w-4 h-4 shrink-0 rounded"
        onError={(e) => {
          e.currentTarget.style.visibility = "hidden";
        }}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-fg truncate">
          {title}
        </span>
        <span
          className="block text-[10px] text-fgMuted font-mono truncate"
          dir="ltr"
        >
          {subtitle ?? hostOf(url)}
        </span>
      </span>
    </button>
    {onRemove && (
      <button
        type="button"
        onClick={onRemove}
        title={removeTitle}
        className="absolute left-2 top-1/2 -translate-y-1/2 text-fgSubtle hover:text-danger opacity-0 group-hover:opacity-100 transition"
      >
        <Icons.close className="w-3.5 h-3.5" />
      </button>
    )}
  </div>
);

/* ------------------------------------------------------- custom columns -- */

function CustomColumn({ column, onAddItem, onRemoveItem, onEdit, onRemove }) {
  const { state } = useStore();
  const a = accent(column.accent);
  const fa = state.settings.faDigits;

  return (
    <div className="bg-canvas border border-borderDark rounded-2xl p-4 space-y-3 flex flex-col">
      <div className="flex items-center justify-between pb-2 border-b border-borderDark/70">
        <span
          className={`text-xs font-bold flex items-center gap-1.5 min-w-0 ${a.text}`}
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${a.dot}`} />
          <span className="truncate">{column.title}</span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] text-fgSubtle font-mono">
            {num(column.items.length, fa)}
          </span>
          <button
            type="button"
            onClick={onEdit}
            className="text-fgSubtle hover:text-fg transition"
            title="ویرایش ستون"
          >
            <Icons.gear className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="text-fgSubtle hover:text-danger transition"
            title="حذف ستون"
          >
            <Icons.trash className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-2 overflow-y-auto max-h-80 pl-1 flex-1">
        {column.items.map((item) => (
          <LinkRow
            key={item.id}
            url={item.url}
            title={item.title}
            onRemove={() => onRemoveItem(item.id)}
            removeTitle="حذف نشانک"
          />
        ))}
        {column.items.length === 0 && (
          <p className="text-[11px] text-fgSubtle text-center py-4">
            خالی است.
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={onAddItem}
        className="w-full py-1.5 rounded-xl border border-dashed border-borderDark text-[11px] text-fgMuted hover:text-brand hover:border-emerald-500/40 transition flex items-center justify-center gap-1"
      >
        <Icons.plus className="w-3 h-3" />
        افزودن نشانک
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ tab -- */

export default function Bookmarks() {
  const { state, update } = useStore();
  const toast = useToast();
  const [itemDraft, setItemDraft] = useState(null);
  const [columnDraft, setColumnDraft] = useState(null);

  const loadTabs = useCallback(() => listOpenTabs(), []);
  const loadBm = useCallback(() => listBookmarks(20), []);
  const loadTop = useCallback(() => listTopSites(10), []);

  const saveItem = () => {
    const url = normalizeUrl(itemDraft.url);
    const title = itemDraft.title.trim() || hostOf(url);
    if (!url) return toast("آدرس الزامی است", "error");
    update((prev) => ({
      ...prev,
      columns: prev.columns.map((c) =>
        c.id === itemDraft.columnId
          ? { ...c, items: [...c.items, { id: nanoId(), title, url }] }
          : c,
      ),
    }));
    setItemDraft(null);
    toast(`نشانک «${title}» افزوده شد`);
  };

  const saveColumn = () => {
    if (!columnDraft.title.trim()) return toast("نام ستون الزامی است", "error");
    update((prev) => ({
      ...prev,
      columns: prev.columns.some((c) => c.id === columnDraft.id)
        ? prev.columns.map((c) =>
            c.id === columnDraft.id ? { ...c, ...columnDraft } : c,
          )
        : [...prev.columns, { ...columnDraft, items: [] }],
    }));
    setColumnDraft(null);
    toast("ستون ذخیره شد");
  };

  const removeColumn = (id) => {
    update((prev) => ({
      ...prev,
      columns: prev.columns.filter((c) => c.id !== id),
    }));
    toast("ستون حذف شد");
  };

  const removeItem = (columnId, itemId) =>
    update((prev) => ({
      ...prev,
      columns: prev.columns.map((c) =>
        c.id === columnId
          ? { ...c, items: c.items.filter((i) => i.id !== itemId) }
          : c,
      ),
    }));

  const saveTabToColumn = (tab) => {
    const target = state.columns[0];
    if (!target) return toast("ابتدا یک ستون بسازید", "error");
    update((prev) => ({
      ...prev,
      columns: prev.columns.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              items: [
                ...c.items,
                { id: nanoId(), title: tab.title, url: tab.url },
              ],
            }
          : c,
      ),
    }));
    toast(`در «${target.title}» ذخیره شد`);
  };

  return (
    <div className="space-y-6 fade-in">
      <Card className="p-6 sm:p-8 space-y-6">
        <CardHead
          icon="🔖"
          title="مدیریت تب‌ها و بوکمارک‌های توسعه"
          subtitle="تب‌های باز مرورگر، پربازدیدها و ستون‌های دلخواه شما"
          aside={
            <div className="flex items-center gap-2 shrink-0">
              <Button
                className="px-3 py-2"
                onClick={() =>
                  setColumnDraft({ id: nanoId(), title: "", accent: "emerald" })
                }
              >
                <Icons.plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">ستون جدید</span>
              </Button>
            </div>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <LivePanel
            title="تب‌های باز مرورگر"
            accentName="emerald"
            permission="tabs"
            emptyHint="برای نمایش تب‌های باز، اجازه دسترسی به تب‌ها لازم است."
            load={loadTabs}
            render={(t) => (
              <div key={t.id} className="group relative">
                <button
                  type="button"
                  onClick={() => focusTab(t.id)}
                  className={`w-full text-right p-2.5 rounded-xl border transition flex items-center gap-2.5 ${
                    t.active
                      ? "bg-emerald-500/10 border-emerald-500/40"
                      : "bg-surface hover:bg-elevated border-borderDark"
                  }`}
                >
                  <img
                    src={t.favIconUrl || faviconUrl(t.url, 32)}
                    alt=""
                    className="w-4 h-4 shrink-0 rounded"
                    onError={(e) => {
                      e.currentTarget.style.visibility = "hidden";
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-fg truncate">
                      {t.title}
                    </span>
                    <span
                      className="block text-[10px] text-fgMuted font-mono truncate"
                      dir="ltr"
                    >
                      {hostOf(t.url)}
                    </span>
                  </span>
                </button>
                <div className="absolute left-2 top-1/2 -translate-y-1/2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                  <button
                    type="button"
                    onClick={() => saveTabToColumn(t)}
                    title="ذخیره به‌عنوان نشانک"
                    className="text-fgSubtle hover:text-brand"
                  >
                    <Icons.bookmark className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => closeTab(t.id)}
                    title="بستن تب"
                    className="text-fgSubtle hover:text-danger"
                  >
                    <Icons.close className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          />

          <LivePanel
            title="نشانک‌های اخیر مرورگر"
            accentName="amber"
            permission="bookmarks"
            emptyHint="برای خواندن نشانک‌های کروم، اجازه دسترسی لازم است."
            load={loadBm}
            render={(b) => <LinkRow key={b.id} url={b.url} title={b.title} />}
          />

          <LivePanel
            title="پربازدیدترین سایت‌ها"
            accentName="cyan"
            permission="topSites"
            emptyHint="برای نمایش سایت‌های پربازدید، اجازه دسترسی لازم است."
            load={loadTop}
            render={(s) => <LinkRow key={s.url} url={s.url} title={s.title} />}
          />
        </div>
      </Card>

      {/* <Card className="p-6 sm:p-8 space-y-4">
        <CardHead
          title="ستون‌های دلخواه"
          subtitle="نشانک‌های شخصی، ذخیره‌شده به صورت محلی"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {state.columns.map((c) => (
            <CustomColumn
              key={c.id}
              column={c}
              onAddItem={() =>
                setItemDraft({ columnId: c.id, title: "", url: "" })
              }
              onRemoveItem={(itemId) => removeItem(c.id, itemId)}
              onEdit={() =>
                setColumnDraft({ id: c.id, title: c.title, accent: c.accent })
              }
              onRemove={() => removeColumn(c.id)}
            />
          ))}
          {state.columns.length === 0 && (
            <p className="text-xs text-fgSubtle col-span-full text-center py-8">
              هیچ ستونی وجود ندارد — یکی بسازید.
            </p>
          )}
        </div>
      </Card> */}

      <Modal
        open={Boolean(itemDraft)}
        title="افزودن نشانک"
        onClose={() => setItemDraft(null)}
        footer={
          <>
            <Button onClick={() => setItemDraft(null)}>انصراف</Button>
            <Button variant="primary" onClick={saveItem}>
              افزودن
            </Button>
          </>
        }
      >
        {itemDraft && (
          <>
            <Field label="عنوان" hint="خالی بگذارید تا از دامنه ساخته شود.">
              <Input
                autoFocus
                value={itemDraft.title}
                onChange={(e) =>
                  setItemDraft({ ...itemDraft, title: e.target.value })
                }
                placeholder="MDN Web Docs"
              />
            </Field>
            <Field label="آدرس">
              <Input
                dir="ltr"
                className="code-font"
                value={itemDraft.url}
                onChange={(e) =>
                  setItemDraft({ ...itemDraft, url: e.target.value })
                }
                onKeyDown={(e) => e.key === "Enter" && saveItem()}
                placeholder="https://developer.mozilla.org"
              />
            </Field>
          </>
        )}
      </Modal>

      <Modal
        open={Boolean(columnDraft)}
        title="ستون نشانک"
        onClose={() => setColumnDraft(null)}
        footer={
          <>
            <Button onClick={() => setColumnDraft(null)}>انصراف</Button>
            <Button variant="primary" onClick={saveColumn}>
              ذخیره
            </Button>
          </>
        }
      >
        {columnDraft && (
          <>
            <Field label="نام ستون">
              <Input
                autoFocus
                value={columnDraft.title}
                onChange={(e) =>
                  setColumnDraft({ ...columnDraft, title: e.target.value })
                }
                onKeyDown={(e) => e.key === "Enter" && saveColumn()}
                placeholder="منابع طراحی"
              />
            </Field>
            <Field label="رنگ">
              <Select
                value={columnDraft.accent}
                onChange={(e) =>
                  setColumnDraft({ ...columnDraft, accent: e.target.value })
                }
              >
                <option value="emerald">سبز</option>
                <option value="cyan">فیروزه‌ای</option>
                <option value="blue">آبی</option>
                <option value="amber">کهربایی</option>
                <option value="purple">بنفش</option>
                <option value="rose">سرخ</option>
              </Select>
            </Field>
          </>
        )}
      </Modal>
    </div>
  );
}
