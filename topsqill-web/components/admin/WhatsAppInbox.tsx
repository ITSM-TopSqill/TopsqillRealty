"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clientApi } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { Empty } from "@/components/ui";

type Chat = {
  id: string; phone: string; name: string | null; direction: "in" | "out"; kind: string; body: string | null; createdAt: string; unread: number;
  memberId: string | null; memberName: string | null; memberType: string | null;
};
type Message = { id: string; direction: "in" | "out"; kind: string; body: string | null; hasFile: boolean; error: string | null; createdAt: string };
type Thread = { phone: string; name: string | null; canReplyUntil: string | null; items: Message[] };

const KIND: Record<string, string> = { image: "📷 Photo", video: "🎬 Video", audio: "🎤 Voice message", document: "📄 Document", sticker: "Sticker", location: "📍 Location", contact: "👤 Contact", other: "A message this page can't show" };

export function WhatsAppInbox() {
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const open = useRef<string | null>(null);

  const load = useCallback(async () => {
    try { const r = await clientApi<{ items: Chat[] }>("/v1/admin/whatsapp"); setChats(r.items); return r.items; }
    catch (e) { setError((e as Error).message); setChats((c) => c ?? []); return []; }
  }, []);
  const show = useCallback(async (c: Chat) => {
    try {
      const t = await clientApi<Thread>(`/v1/admin/whatsapp/${c.id}`);
      if (open.current !== c.phone) return; // another chat was opened meanwhile
      setThread(t);
      setChats((all) => all?.map((x) => (x.phone === c.phone ? { ...x, unread: 0 } : x)) ?? null);
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(async () => {
      if (document.hidden) return;
      const mine = (await load()).find((c) => c.phone === open.current);
      if (mine?.unread) show(mine);
    }, 15_000);
    return () => clearInterval(t);
  }, [load, show]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [thread?.items.length]);

  const pick = (c: Chat) => { open.current = c.phone; setPhone(c.phone); setThread(null); setText(""); setError(""); show(c); };
  const chosen = chats?.find((c) => c.phone === phone);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen || !text.trim()) return;
    setBusy(true); setError("");
    try {
      const t = await clientApi<Thread>(`/v1/admin/whatsapp/${chosen.id}/reply`, { method: "POST", body: { text } });
      if (open.current === chosen.phone) { setThread(t); setText(""); }
      load();
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  if (!chats) return <p className="muted small">Loading…</p>;
  if (!chats.length) return <>{error ? <p className="error" role="alert">{error}</p> : null}<Empty title="No messages yet" text="When someone writes to your WhatsApp number, their message appears here and you get an alert." /></>;

  const canReply = !!thread?.canReplyUntil && new Date(thread.canReplyUntil).getTime() > Date.now();
  return (
    <div className={`wai card${phone ? " open" : ""}`}>
      <div className="wai-list" role="list" aria-label="Chats">
        {chats.map((c) => (
          <button key={c.phone} type="button" role="listitem" className={c.phone === phone ? "on" : ""} aria-current={c.phone === phone} onClick={() => pick(c)}>
            <span className="spread" style={{ gap: 8 }}>
              <b className="ell">{c.name || c.memberName || c.phone}</b>
              <small className="muted" style={{ flexShrink: 0 }}>{timeAgo(c.createdAt)}</small>
            </span>
            <span className="spread" style={{ gap: 8 }}>
              <span className="small muted ell">{c.direction === "out" ? "You: " : ""}{c.kind === "text" ? c.body : KIND[c.kind] ?? "Message"}</span>
              {c.unread ? <span className="wai-n" aria-label={`${c.unread} unread`}>{c.unread}</span> : null}
            </span>
          </button>
        ))}
      </div>
      <div className="wai-chat">
        {!phone ? <p className="muted small" style={{ margin: "auto" }}>Choose a chat to read it.</p> : (
          <>
            <div className="wai-head">
              <button type="button" className="btn btn-g sm wai-back" onClick={() => { open.current = null; setPhone(null); setThread(null); }}>← Chats</button>
              <div style={{ minWidth: 0 }}>
                <b className="ell" style={{ display: "block" }}>{chosen?.name || chosen?.memberName || phone}</b>
                <span className="small muted"><a href={`tel:${phone}`}>{phone}</a> · {chosen?.memberId ? `Topsqill ${chosen.memberType === "buyer" ? "buyer" : "seller"}` : "Not a member"}</span>
              </div>
            </div>
            <div className="wai-msgs">
              {!thread ? <p className="muted small">Loading…</p> : thread.items.map((m) => (
                <div key={m.id} className={`wai-msg ${m.direction}`}>
                  {m.kind !== "text" ? <div>{KIND[m.kind] ?? "Message"}</div> : null}
                  {m.hasFile && (m.kind === "image" || m.kind === "audio") ? <FileView id={m.id} kind={m.kind} /> : null}
                  {m.body ? <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.body}</div> : null}
                  <small className="muted">{timeAgo(m.createdAt)}{m.direction === "out" ? " · sent" : ""}</small>
                  {m.error ? <small className="error" style={{ display: "block" }}>Not delivered: {m.error}</small> : null}
                </div>
              ))}
              <div ref={end} />
            </div>
            {error ? <p className="error small" role="alert" style={{ padding: "0 14px" }}>{error}</p> : null}
            {thread && !canReply ? (
              <p className="small muted wai-foot">It&apos;s been more than 24 hours since their last message, so WhatsApp doesn&apos;t allow a reply here. You can call them on <a href={`tel:${phone}`}>{phone}</a>.</p>
            ) : thread ? (
              <form className="wai-foot row" style={{ gap: 8, alignItems: "flex-end" }} onSubmit={send}>
                <textarea aria-label="Your reply" rows={2} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a reply" style={{ flex: 1 }} />
                <button className="btn btn-ai" disabled={busy || !text.trim()}>{busy ? "Sending…" : "Send"}</button>
              </form>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/** Fetched only when asked for: WhatsApp keeps files for a limited time. */
function FileView({ id, kind }: { id: string; kind: string }) {
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  async function load() {
    setNote("Opening…");
    try {
      const res = await fetch(`/api/proxy/v1/admin/whatsapp/${id}/file`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? "That file couldn't be opened.");
      setUrl(URL.createObjectURL(await res.blob())); setNote("");
    } catch (e) { setNote((e as Error).message); }
  }
  if (url) return kind === "image"
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={url} alt="Photo they sent" style={{ maxWidth: "100%", maxHeight: 320, borderRadius: 10, display: "block" }} />
    : <audio controls src={url} style={{ maxWidth: "100%" }} />;
  return <div>{note ? <span className="small">{note}</span> : <button type="button" className="linklike small" onClick={load}>{kind === "image" ? "Show photo" : "Play"}</button>}</div>;
}
