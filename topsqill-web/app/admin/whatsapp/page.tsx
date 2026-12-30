import { WhatsAppInbox } from "@/components/admin/WhatsAppInbox";

export default function WhatsAppInboxPage() {
  return (
    <>
      <h1>WhatsApp inbox</h1>
      <p className="muted small adm-sub">People who wrote to Topsqill&apos;s WhatsApp number. You can reply within 24 hours of their last message. Messages are kept for 180 days.</p>
      <WhatsAppInbox />
    </>
  );
}
