"use strict";

const SUPABASE_URL = "https://rselarwrpuxekjblhdyy.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_bUh5neBOmbVrdX5axuepiA_EpigRSEe";

const supabaseConfigured =
  SUPABASE_URL.startsWith("https://") && !SUPABASE_ANON_KEY.startsWith("PASTE_");

const initialUrlHash = window.location.hash;

const db = supabaseConfigured
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;
