"use strict";

/* =========================================================
   AquaTrack – supabase-config.js
   Connects the app to your Supabase project.

   1. In Supabase open: Project Settings > API
   2. Copy "Project URL" and the "anon public" key into the two
      lines below (keep the quotation marks).
   ========================================================= */

const SUPABASE_URL = "https://rselarwrpuxekjblhdyy.supabase.co";        // e.g. https://abcdxyz.supabase.co
const SUPABASE_ANON_KEY = "sb_publishable_bUh5neBOmbVrdX5axuepiA_EpigRSEe";

// True once both values above have been replaced. script.js checks this
// so it can show a friendly message instead of crashing.
const supabaseConfigured =
  SUPABASE_URL.startsWith("https://") && !SUPABASE_ANON_KEY.startsWith("PASTE_");

// A password-reset email link opens the login page with a secret token after the "#" in the address.
// Supabase erases it as soon as the client starts, so we keep a copy here for script.js to read.
const initialUrlHash = window.location.hash;

// `db` is the connection used everywhere else in the app.
// (The library itself is loaded from a CDN <script> tag in index.html.)
// The anon key is meant to be public: what each person may read or change
// is controlled by the security rules (RLS) in schema.sql, not by hiding the key.
const db = supabaseConfigured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;
