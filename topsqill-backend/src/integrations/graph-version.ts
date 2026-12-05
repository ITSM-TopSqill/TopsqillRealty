/**
 * The Facebook Graph API version used for member connections (Facebook/Instagram
 * photo import, the media inbox, WhatsApp). One place to move it, and
 * META_GRAPH_VERSION overrides it without a code change. Ads use their own
 * admin setting (Admin → Ads → API version).
 * v23.0 is supported by Meta until about Oct 2027.
 */
export const GRAPH_VERSION = /^v\d+\.\d+$/.test(process.env.META_GRAPH_VERSION ?? "") ? process.env.META_GRAPH_VERSION! : "v23.0";
