// ==UserScript==
// @name         Purge – Discord message cleaner
// @namespace    local.purge
// @version      2.0.0
// @description  Delete your own Discord messages by date range (calendar), keywords, or a vulgar-word list. Newest first by default, keeps going until the range is empty, rate-limit-safe pacing.
// @match        https://discord.com/*
// @run-at       document-idle
// @noframes
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   *  Config
   * ------------------------------------------------------------------ */
  const API = 'https://discord.com/api/v9';
  const DISCORD_EPOCH = 1420070400000n;
  const PAGE = 25;          // Discord's search returns 25 results per page
  const MAX_PASSES = 6;     // safety cap on double-check passes after the first sweep
  const SETTLE_MS = 45000;  // pause before a double-check so Discord's search index can catch up
  const isDeletableType = (t) => t === 0 || (t >= 6 && t <= 21); // same rule Undiscord uses
  // Discord error codes that just mean "can't delete this one" (archived thread, no access, system message...)
  const BENIGN_CODES = new Set([10003, 10008, 50001, 50013, 50021, 50083]);
  const SPEEDS = {
    safe:   { del: [2200, 4200], search: [2500, 4000], breakEvery: 20, breakMs: [10000, 20000] },
    normal: { del: [1200, 2400], search: [1800, 3000], breakEvery: 30, breakMs: [8000, 15000] },
    fast:   { del: [800, 1500],  search: [1500, 2500], breakEvery: 40, breakMs: [5000, 9000] },
  };
  // Word lists are tiered. Strong = profanity, slurs, direct insults, threats.
  // Medium adds rude phrases, annoyance words, sexual terms. Everything adds common everyday words (high false-positive).
  const TIERS = {
    strong: [
      "fuck", "fucking", "fucked", "fucker", "fck", "fk", "fuk", "fuq", "fcuk", "fuckface", "fuckboy",
      "fuckwit", "dumbfuck", "dumbshit", "motherfucker", "motherfucking", "mf", "mfer", "mothafucka", "shit",
      "shitty", "sht", "shithead", "shitass", "dipshit", "bullshit", "dogshit", "bitch", "btch", "biatch",
      "bitches", "bitchy", "bitchass", "asshole", "ass", "azz", "arse", "arsehole", "asshat", "asswipe",
      "assclown", "jackass", "bastard", "dick", "dik", "dickhead", "dickwad", "dickweed", "cock", "cocksucker",
      "pussy", "cunt", "twat", "prick", "wanker", "douche", "douchebag", "stfu", "gtfo", "stupid", "dumb",
      "dumbass", "idiot", "moron", "imbecile", "retard", "retarded", "retards", "tard", "sped", "spastic",
      "spaz", "mongoloid", "ugly", "uglier", "ugliest", "fugly", "uggo", "hideous", "fat", "fatty", "fatass",
      "fatso", "loser", "trash", "worthless", "pathetic", "useless", "scum", "scumbag", "freak", "psycho",
      "slut", "slutty", "whore", "hoe", "thot", "skank", "disgusting", "nigger", "nigga", "nigg", "niggah",
      "nibba", "nibber", "negger", "ngga", "nga", "ng", "neeka", "neega", "nigra", "niqqa", "negro", "coon",
      "darkie", "spic", "wetback", "beaner", "chink", "chinaman", "slanty", "gook", "jap", "nip", "zipperhead",
      "paki", "dothead", "towelhead", "raghead", "jihadi", "kike", "yid", "heeb", "jewboy", "wop", "wog",
      "dago", "honky", "whitey", "faggot", "fag", "dyke", "homo", "tranny", "troon", "shemale", "lesbo", "kys",
      "kms", "unalive", "rape", "raped", "rapist", "molest", "pedo", "pedophile", "groomer", "loli", "lolicon",
      "shota", "ass hat", "cock sucker", "son of a bitch", "sonofabitch", "shut up", "shut the fuck up",
      "fuck off", "piss off", "f off", "go to hell", "burn in hell", "rot in hell", "kiss my ass", "eat shit",
      "hate you", "you suck", "kill yourself", "kill myself", "hang yourself", "off yourself", "end yourself",
      "neck yourself", "drink bleach", "hope you die", "hope you choke", "go die", "go jump", "jump off",
      "get cancer", "n word", "nword", "sand nigger", "sand monkey", "sandmonkey", "camel jockey",
      "ching chong", "white trash", "drop dead",
    ],
    medium: [
      "bullcrap", "wank", "tosser", "bellend", "knobhead", "bollocks", "bugger", "turd", "damn", "goddamn",
      "goddamnit", "dammit", "damnit", "piss", "pissed", "pissant", "crap", "wtf", "ffs", "stupidity",
      "dumber", "dumbest", "idiotic", "moronic", "brainless", "braindead", "brain dead", "no brain", "halfwit",
      "dimwit", "nitwit", "numbskull", "dunce", "buffoon", "foolish", "clueless", "ignorant", "uneducated",
      "illiterate", "gullible", "airhead", "bozo", "clown", "numpty", "muppet", "butterface", "repulsive",
      "revolting", "obese", "chubby", "tubby", "blob", "hippo", "pig", "cow", "lard", "shorty", "anorexic",
      "bony", "pimple", "pimples", "acne", "zit", "buck teeth", "four eyes", "gremlin", "hag", "chopped",
      "gross", "trashy", "garbage", "pitiful", "failure", "reject", "irrelevant", "insignificant",
      "forgettable", "unwanted", "unlovable", "dirtbag", "sleazebag", "lowlife", "parasite", "leech",
      "cockroach", "vermin", "maggot", "waste of space", "waste of air", "weirdo", "creep", "pervert", "perv",
      "degenerate", "deviant", "sicko", "psychotic", "unhinged", "deranged", "lunatic", "maniac", "nutjob",
      "bonkers", "delusional", "jerk", "jackal", "evil", "abusive", "abuser", "manipulator", "gaslight",
      "gaslighting", "liar", "fraud", "phony", "scammer", "scam", "thief", "snitch", "backstabber", "traitor",
      "hypocrite", "spoiled", "brat", "bratty", "arrogant", "conceited", "narcissist", "narcissistic",
      "obnoxious", "insufferable", "unbearable", "whiny", "whining", "clingy", "needy", "desperate",
      "melodramatic", "overreacting", "tacky", "tasteless", "ratchet", "ghetto", "wack", "laughable",
      "embarrassing", "embarrassment", "disgrace", "incel", "neckbeard", "virgin", "simp", "cuck", "cuckold",
      "soyboy", "femoid", "foid", "feminazi", "bimbo", "irritating", "irritated", "irritation", "annoying",
      "annoyed", "aggravating", "exhausting", "tiresome", "pestering", "bothersome", "infuriating",
      "maddening", "triggered", "shut it", "shut your mouth", "i hate", "nobody cares", "no one cares",
      "nobody asked", "no one asked", "who asked", "don't care", "idgaf", "get a life", "get a job",
      "get help", "seek help", "needs therapy", "see a therapist", "touch grass", "go outside", "log off",
      "grow up", "act your age", "learn to read", "read a book", "cry about it", "crybaby", "cry baby",
      "boo hoo", "deal with it", "get over it", "stay mad", "seethe", "blow me", "screw you", "bite me",
      "cancer", "aids", "cripple", "autistic", "downie", "midget", "schizo", "lobotomy", "shylock", "guido",
      "cracker", "redneck", "hillbilly", "gringo", "gypsy", "pikey", "slag", "tramp", "harlot", "murder",
      "sexting", "hentai", "ecchi", "doujin", "yaoi", "yuri", "futanari", "tentacle", "ahegao", "porn",
      "porno", "pornhub", "xvideos", "xxx", "nsfw", "lewd", "nude", "nudes", "send nudes", "blowjob",
      "handjob", "rimjob", "cumming", "jizz", "orgasm", "horny", "boner", "erection", "boobs", "tits",
      "titties", "tiddies", "titty", "nipples", "cleavage", "twerk", "butthole", "dildo", "vagina", "penis",
      "testicles", "milf", "onlyfans", "fap", "fapping", "masturbate", "jerk off", "erotic", "rule34", "r34",
      "bdsm", "gooner", "goon", "orgy", "threesome", "incest", "bestiality", "suck my dick", "eat my pussy",
    ],
    everything: [
      "sob", "fool", "dense", "slow", "whale", "bald", "balding", "tiny", "skinny", "greasy", "smelly",
      "stink", "stinky", "hairy", "troll", "goblin", "toad", "dirty", "nasty", "foul", "vile", "worm", "pest",
      "waste", "weird", "creepy", "crazy", "insane", "obsessed", "stalker", "toxic", "fake", "rat", "snake",
      "pos", "selfish", "childish", "immature", "petty", "entitled", "dramatic", "jealous", "bitter", "mad",
      "tryhard", "wannabe", "basic", "lame", "boring", "cringe", "cringey", "cringy", "corny", "karen",
      "sensitive", "go away", "get lost", "leave me alone", "didnt ask", "didn't ask", "dont care", "idc",
      "cope", "ratio", "sucks", "sucker", "queer", "gay", "black", "white", "african", "muslim", "jew",
      "jewish", "arab", "hindu", "asian", "mexican", "terrorist", "monkey", "die", "dies", "dying", "dead",
      "death", "kill", "killer", "jump", "rope", "choke", "drown", "bomb", "bombing", "shoot", "stab",
      "beat you", "punch", "slap", "sex", "sexy", "naked", "bj", "cum", "booty", "anal", "anus", "balls",
      "kink", "fetish", "stripper", "hooker", "prostitute", "escort", "pimp",
    ],
  };
  const tierWords = (t) => t === 'strong' ? TIERS.strong
    : t === 'medium' ? [...TIERS.strong, ...TIERS.medium]
    : [...TIERS.strong, ...TIERS.medium, ...TIERS.everything];

  /* ------------------------------------------------------------------ *
   *  Helpers
   * ------------------------------------------------------------------ */
  const rand = (a, b) => Math.floor(a + Math.random() * (b - a));
  const snow = (ms) => { const d = BigInt(Math.trunc(ms)) - DISCORD_EPOCH; return d > 0n ? d << 22n : 0n; };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fmt = (d) => d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const secs = (ms) => `${Math.round(ms / 1000)}s`;
  const fmtDur = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
  };
  const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dayAfter = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);

  const state = { running: false, stop: false, extraDelay: 0, token: null, me: null };

  /* ------------------------------------------------------------------ *
   *  Timing: a sleep that Stop can interrupt, and that keeps its pace when
   *  the tab is in the background. Chrome slows ordinary timers in hidden
   *  tabs to roughly one tick a minute, which would make an overnight run
   *  crawl, so the sleep runs on a tiny Web Worker timer when allowed.
   * ------------------------------------------------------------------ */
  let wake = null, worker = null, tickId = 0;
  const ticks = new Map();

  function sleep(ms) {
    return new Promise((resolve) => {
      let t = null, id = null;
      const fin = () => {
        clearTimeout(t);
        if (id !== null) ticks.delete(id);
        if (wake === fin) wake = null;
        resolve();
      };
      wake = fin;
      if (worker) {
        id = ++tickId;
        ticks.set(id, fin);
        worker.postMessage({ id, ms });
        t = setTimeout(fin, ms + 20000); // safety net in case the worker ever goes quiet
      } else {
        t = setTimeout(fin, ms);
      }
    });
  }

  async function setupTimer() {
    if (worker) return;
    try {
      const src = 'onmessage=function(e){var d=e.data;setTimeout(function(){postMessage(d.id)},d.ms)}';
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      w.onmessage = (e) => { const f = ticks.get(e.data); if (f) f(); };
      w.onerror = () => { if (worker === w) worker = null; };
      const ok = await new Promise((resolve) => {
        const id = ++tickId;
        const t = setTimeout(() => { ticks.delete(id); resolve(false); }, 3000);
        ticks.set(id, () => { clearTimeout(t); ticks.delete(id); resolve(true); });
        w.postMessage({ id, ms: 50 });
      });
      if (ok) worker = w; else w.terminate();
    } catch (_) { /* blocked by the browser or Discord's security policy: plain timers it is */ }
  }

  // Ask the browser not to let the screen/computer go idle while a run is active.
  let wakeLock = null;
  async function keepAwake() {
    try {
      if (wakeLock) return true;
      if (!navigator.wakeLock) return false;
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
      return true;
    } catch (_) { return false; }
  }
  async function releaseAwake() {
    try { if (wakeLock) await wakeLock.release(); } catch (_) { /* ignore */ }
    wakeLock = null;
  }
  document.addEventListener('visibilitychange', () => {
    if (state.running && document.visibilityState === 'visible') keepAwake();
  });

  /* ------------------------------------------------------------------ *
   *  Session
   * ------------------------------------------------------------------ */
  function getToken() {
    if (state.token) return state.token;
    let token = null;
    // Method 1: read the token from Discord's own already-logged-in session (no storage tricks)
    try {
      let found = null;
      window.webpackChunkdiscord_app.push([[Symbol()], {}, (req) => {
        for (const m of Object.values(req.c || {})) {
          try {
            const ex = m.exports;
            for (const c of [ex?.default, ex?.Z, ex]) {
              if (c && typeof c.getToken === 'function') {
                const t = c.getToken();
                if (typeof t === 'string') found = t;
              }
            }
          } catch (_) {}
        }
      }]);
      window.webpackChunkdiscord_app.pop();
      token = found;
    } catch (_) {}
    // Method 2 (fallback only): iframe localStorage. No beforeunload event, which can sign you out.
    if (!token) {
      try {
        const ifr = document.body.appendChild(document.createElement('iframe'));
        const raw = ifr.contentWindow.localStorage.token;
        ifr.remove();
        if (raw) token = JSON.parse(raw);
      } catch (_) {}
    }
    state.token = token;
    return token;
  }

  function getContext() {
    const m = location.pathname.match(/^\/channels\/(@me|\d+)\/(\d+)/);
    if (!m) return null;
    return { guild: m[1], channel: m[2], isDM: m[1] === '@me' };
  }

  /* ------------------------------------------------------------------ *
   *  API wrapper: waits out rate limits, retries Discord hiccups and
   *  network drops, and only gives up on things that retrying can't fix.
   * ------------------------------------------------------------------ */
  async function api(path, opts = {}) {
    let errs = 0, limited = 0;
    for (;;) {
      if (state.stop) throw new Error('stopped');
      let res;
      try {
        res = await fetch(API + path, {
          ...opts,
          headers: { Authorization: getToken(), 'Content-Type': 'application/json' },
        });
      } catch (e) {
        if (++errs > 12) throw new Error('Network keeps failing: ' + e.message);
        const w = Math.min(3000 * 2 ** (errs - 1), 60000);
        log(`Network problem (${e.message}). Retrying in ${secs(w)}…`);
        await sleep(w);
        continue;
      }
      if (res.status === 429 || res.status === 202) {
        if (++limited > 40) throw new Error('Discord keeps rate-limiting this request. Try again later.');
        const j = await res.json().catch(() => ({}));
        const s = Number(j.retry_after) || Number(res.headers.get('retry-after')) || 5;
        if (s > 1800) throw new Error(`Discord asked for a ${Math.round(s / 60)}-minute pause. Stopping to be safe, try again later.`);
        const wait = s * 1000 + rand(500, 1500);
        if (res.status === 429) state.extraDelay = Math.min(state.extraDelay + 400, 5000);
        log(res.status === 429
          ? `Rate limited. Waiting ${(wait / 1000).toFixed(1)}s…`
          : `Discord is indexing. Waiting ${(wait / 1000).toFixed(1)}s…`);
        await sleep(wait);
        continue;
      }
      if (res.status >= 500) {
        if (++errs > 12) return res;
        const w = Math.min(3000 * 2 ** (errs - 1), 60000);
        log(`Discord error (HTTP ${res.status}). Retrying in ${secs(w)}…`);
        await sleep(w);
        continue;
      }
      if (res.status === 401) {
        state.token = null;
        throw new Error('Discord rejected your login token (HTTP 401). Reload Discord and click Start again.');
      }
      return res;
    }
  }

  /* ------------------------------------------------------------------ *
   *  Matching
   * ------------------------------------------------------------------ */
  function buildMatcher(opts) {
    const words = [];
    if (opts.useKeywords) words.push(...opts.keywords);
    if (opts.useVulgar) words.push(...opts.vulgar);
    const clean = [...new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean))];
    if (!clean.length) return null;
    const body = clean.map(esc).join('|');
    const re = new RegExp(opts.wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${body})(?:s|es|d|ed|ing|er|ers|y|ass)?(?![\\p{L}\\p{N}_])` : body, 'iu');
    // also test a "de-leeted" copy so f*ck, sh1t, n1gga-style swaps are caught
    const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '9': 'g', '@': 'a', '$': 's', '*': '' };
    const deLeet = (t) => t.replace(/\S+/g, (w) => (/[a-z]/i.test(w) ? w.replace(/[0134579@$*]/g, (c) => LEET[c]) : w));
    return (msg) => {
      const c = msg.content || '';
      return re.test(c) || re.test(deLeet(c));
    };
  }

  /* ------------------------------------------------------------------ *
   *  Core purge logic
   *
   *  Paging is done with an ID cursor, not page offsets. Discord's search
   *  index lags behind deletions: for a while it keeps counting messages
   *  you just deleted, but returns an empty page for them. The old
   *  offset-based loop read that empty page as "no more messages" and
   *  quit after a page or two. Here the search window simply moves past
   *  everything already handled, so those stale entries are never revisited,
   *  and an empty page only ends the run when Discord says nothing is left.
   * ------------------------------------------------------------------ */
  async function deleteMessage(msg) {
    const r = await api(`/channels/${msg.channel_id}/messages/${msg.id}`, { method: 'DELETE' });
    if (r.status === 204) return { result: 'deleted' };
    if (r.status === 404) return { result: 'gone' };           // already deleted
    const body = await r.json().catch(() => ({}));
    return { result: 'failed', status: r.status, code: body.code, why: body.message || '' };
  }

  // One walk through the date range. Returns how many messages it deleted.
  async function sweep(opts, matcher, totals) {
    const { ctx } = opts;
    const speed = SPEEDS[opts.speed];
    const newest = opts.order !== 'oldest';
    let lo = opts.start ? snow(dayStart(opts.start).getTime()) : null;   // min_id (exclusive)
    let hi = opts.end ? snow(dayAfter(opts.end).getTime()) : null;       // max_id (exclusive)
    const base = ctx.isDM ? `/channels/${ctx.channel}/messages/search` : `/guilds/${ctx.guild}/messages/search`;
    const url = (offset) => {
      const q = new URLSearchParams({
        author_id: state.me, sort_by: 'timestamp', sort_order: newest ? 'desc' : 'asc', offset: String(offset),
      });
      if (!ctx.isDM) {
        q.set('include_nsfw', 'true');
        if (opts.scope === 'channel') q.set('channel_id', ctx.channel);
      }
      if (lo !== null) q.set('min_id', lo.toString());
      if (hi !== null) q.set('max_id', hi.toString());
      return `${base}?${q}`;
    };

    const r = { deleted: 0, cut: false };
    let hop = 0, stale = 0, searchFails = 0, failStreak = 0, sinceBreak = 0;

    while (!state.stop) {
      const res = await api(url(hop));
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const why = body.message ? `: ${body.message}` : '';
        if (res.status === 400 && hop > 0) {
          log('Discord can’t page any deeper through its stale search entries. Will re-check shortly.');
          r.cut = true;
          break;
        }
        if (res.status === 403 || res.status === 404) throw new Error(`Discord refused the search (HTTP ${res.status}${why}).`);
        if (++searchFails >= 5) throw new Error(`Search keeps failing (HTTP ${res.status}${why}).`);
        log(`Search failed (HTTP ${res.status}). Retrying in 60s… (${searchFails}/5)`);
        await sleep(60000);
        continue;
      }
      searchFails = 0;
      const json = await res.json();
      totals.left = json.total_results ?? 0;
      if (!totals.announced) {
        totals.announced = true;
        log(`Discord reports ${totals.left} of your messages in this range.`);
      }

      const hits = (json.messages || []).map((g) => g.find((m) => m.hit)).filter(Boolean);
      if (!hits.length) {
        if (totals.left <= hop + PAGE) break;                 // nothing beyond this page: the range is done
        // Discord still lists entries for messages that no longer exist (deleted moments ago).
        // They come back as empty pages. Hop over them instead of mistaking them for "the end".
        hop += PAGE;
        if (++stale === 1 || stale % 20 === 0) log(`Skipping stale search entries (${Math.min(hop, totals.left)}/${totals.left})…`);
        await sleep(rand(...speed.search) + state.extraDelay);
        continue;
      }
      hop = 0; stale = 0;

      for (const msg of hits) {
        if (state.stop) break;
        const eligible =
          isDeletableType(msg.type) &&
          !(opts.keepPinned && msg.pinned) &&
          !totals.failedIds.has(msg.id) &&
          (!matcher || matcher(msg));
        if (!eligible) { totals.skipped++; continue; }

        totals.matched++;
        const when = new Date(msg.timestamp).toLocaleString();
        const preview = (msg.content || '[attachment/embed]').replace(/\s+/g, ' ').slice(0, 70);
        if (opts.preview) { log(`WOULD DELETE  ${when}  "${preview}"`); continue; }

        const d = await deleteMessage(msg);
        if (d.result === 'deleted') {
          r.deleted++; totals.deleted++; failStreak = 0;
          if (state.extraDelay > 0) state.extraDelay = Math.max(0, state.extraDelay - 25);
          log(`Deleted  ${when}  "${preview}"`);
        } else if (d.result === 'gone') {
          log(`Already gone  ${when}  "${preview}"`);
          continue;                                            // nothing was really sent, so no need to wait
        } else {
          totals.failedIds.add(msg.id);
          totals.failed = totals.failedIds.size;
          const why = `HTTP ${d.status}${d.why ? ': ' + d.why : ''}`;
          log(`Could not delete (${why}): "${preview}"`);
          failStreak = BENIGN_CODES.has(d.code) ? 0 : failStreak + 1;
          if (failStreak >= 15) throw new Error(`Discord keeps refusing deletions (${why}). Stopping.`);
        }
        setProgress(totals);

        if (++sinceBreak >= speed.breakEvery + rand(-5, 5)) {
          const b = rand(...speed.breakMs);
          log(`Taking a ${secs(b)} break…`);
          await sleep(b);
          sinceBreak = 0;
        } else {
          await sleep(rand(...speed.del) + state.extraDelay);
        }
      }
      if (state.stop) break;

      // Move the search window past everything on this page (deleted, skipped or refused alike).
      const ids = hits.map((m) => BigInt(m.id));
      let edge = ids.reduce((a, b) => (newest ? (b < a ? b : a) : (b > a ? b : a)));
      const prev = newest ? hi : lo;
      if (prev !== null && (newest ? edge >= prev : edge <= prev)) edge = newest ? prev - 1n : prev + 1n; // always move forward
      if (newest) hi = edge; else lo = edge;

      setProgress(totals);
      await sleep(rand(...speed.search) + state.extraDelay);
    }
    return r;
  }

  async function run(opts) {
    const matcher = buildMatcher(opts);
    if ((opts.useKeywords || opts.useVulgar) && !matcher) { log('No keywords entered.'); return; }

    const totals = {
      deleted: 0, matched: 0, skipped: 0, failed: 0, failedIds: new Set(), left: null,
      pass: 1, filter: !!matcher, preview: opts.preview, t0: Date.now(), announced: false,
    };
    let error = null, more = false;
    try {
      for (let pass = 1; pass <= MAX_PASSES && !state.stop; pass++) {
        totals.pass = pass;
        totals.skipped = 0;
        if (pass > 1) {
          log(`Waiting ${secs(SETTLE_MS)} for Discord's search index to settle, then double-checking…`);
          await sleep(SETTLE_MS);
          if (state.stop) break;
          log(`── Pass ${pass}: double-checking for anything left ──`);
        }
        const r = await sweep(opts, matcher, totals);
        if (state.stop || opts.preview) break;
        log(`Pass ${pass} finished: ${r.deleted} deleted.`);
        if (r.deleted === 0 && !r.cut) break;                  // a clean pass: nothing left to delete
        more = pass === MAX_PASSES;
      }
    } catch (e) {
      if (e.message !== 'stopped') error = e;
    }

    const took = fmtDur(Date.now() - totals.t0);
    setProgress(totals);
    if (error) {
      log(`Deleted ${totals.deleted} message(s) in ${took} before the error.`);
      throw error;
    }
    if (state.stop) log(`Stopped. Deleted ${totals.deleted} message(s) in ${took}. Click Start to carry on.`);
    else if (opts.preview) log(`Preview done. ${totals.matched} message(s) would be deleted.`);
    else {
      log(`Done. Deleted ${totals.deleted} message(s) in ${took}.` +
        (totals.failed ? ` ${totals.failed} could not be deleted (locked/archived threads or missing permissions).` : ''));
      if (more) log(`Stopped after ${MAX_PASSES} double-check passes. If anything still looks left, click Start again in a few minutes.`);
    }
  }

  /* ------------------------------------------------------------------ *
   *  UI
   * ------------------------------------------------------------------ */
  let $, logEl, progEl, calState;

  function log(t) {
    if (!logEl) return;
    const line = document.createElement('div');
    line.textContent = t;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
    while (logEl.childNodes.length > 400) logEl.firstChild.remove();
  }
  function setProgress(p) {
    if (!progEl) return;
    progEl.textContent =
      `${p.preview ? 'Would delete' : 'Deleted'}: ${p.preview ? p.matched : p.deleted}   Skipped: ${p.skipped}   Failed: ${p.failed}\n` +
      `${p.filter ? 'Left to scan' : 'Left to delete'}: ${p.left ?? '?'}   Pass ${p.pass}   Elapsed: ${fmtDur(Date.now() - p.t0)}`;
  }

  function buildUI() {
    if (document.getElementById('pg-root')) return;

    const style = document.createElement('style');
    style.textContent = `
      #pg-fab{position:fixed;right:18px;bottom:18px;z-index:99999;width:46px;height:46px;border-radius:50%;
        border:none;background:#5865f2;color:#fff;font-size:22px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.45)}
      #pg-fab:hover{background:#4752c4}
      #pg-panel{position:fixed;right:18px;bottom:74px;z-index:99999;width:360px;max-height:82vh;overflow:auto;
        background:#2b2d31;color:#dbdee1;border-radius:10px;padding:14px;font:13px/1.4 system-ui,sans-serif;
        box-shadow:0 8px 30px rgba(0,0,0,.6);display:none}
      #pg-panel *{box-sizing:border-box}
      #pg-panel h3{margin:0 0 10px;font-size:16px;color:#fff}
      #pg-panel label{display:block;margin:8px 0 3px;font-weight:600;font-size:12px;color:#b5bac1;text-transform:uppercase}
      #pg-panel select,#pg-panel textarea{width:100%;background:#1e1f22;color:#dbdee1;border:1px solid #111214;border-radius:5px;padding:6px}
      #pg-panel textarea{height:54px;resize:vertical}
      #pg-panel .pg-row{display:flex;gap:8px;align-items:center;margin:4px 0}
      #pg-panel .pg-row label{margin:0;text-transform:none;font-weight:400;font-size:13px;color:#dbdee1}
      .pg-cal{background:#1e1f22;border-radius:8px;padding:8px;margin-top:4px}
      .pg-cal-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;color:#fff;font-weight:600}
      .pg-cal-head button{background:none;border:none;color:#b5bac1;font-size:16px;cursor:pointer;padding:2px 10px}
      .pg-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center}
      .pg-dow{color:#80848e;font-size:11px;padding:2px}
      .pg-day{padding:6px 0;border-radius:5px;cursor:pointer}
      .pg-day:hover{background:#35373c}
      .pg-day.in{background:#3c4270}
      .pg-day.edge{background:#5865f2;color:#fff}
      .pg-range{margin-top:6px;color:#b5bac1;font-size:12px}
      .pg-link{color:#00a8fc;cursor:pointer;margin-left:8px}
      .pg-btns{display:flex;gap:8px;margin-top:12px}
      .pg-btns button{flex:1;padding:9px;border:none;border-radius:5px;font-weight:600;cursor:pointer;color:#fff}
      #pg-start{background:#da373c}#pg-stop{background:#4e5058}
      #pg-prog{margin-top:10px;font-size:12px;color:#b5bac1;white-space:pre-line}
      #pg-log{margin-top:6px;height:150px;overflow:auto;background:#1e1f22;border-radius:5px;padding:6px;
        font:11px/1.35 ui-monospace,monospace;color:#a3a6aa;white-space:pre-wrap}
    `;
    document.head.appendChild(style);

    const root = document.createElement('div');
    root.id = 'pg-root';
    root.innerHTML = `
      <button id="pg-fab" title="Purge messages">🧹</button>
      <div id="pg-panel">
        <h3>Purge my messages</h3>

        <label>Where</label>
        <select id="pg-scope">
          <option value="channel">This channel / DM only</option>
          <option value="guild">Entire server (if in a server)</option>
        </select>

        <label>Date range (click start day, then end day)</label>
        <div class="pg-cal">
          <div class="pg-cal-head"><button id="pg-prev">‹</button><span id="pg-title"></span><button id="pg-next">›</button></div>
          <div class="pg-grid" id="pg-grid"></div>
        </div>
        <div class="pg-range"><span id="pg-rangetxt">All time</span><span class="pg-link" id="pg-clear">clear</span></div>

        <label>Delete order</label>
        <select id="pg-order">
          <option value="newest" selected>Newest first (default)</option>
          <option value="oldest">Oldest first</option>
        </select>

        <label>Which messages</label>
        <div class="pg-row"><input type="checkbox" id="pg-usekw"><label for="pg-usekw">Only messages containing my keywords</label></div>
        <textarea id="pg-kw" placeholder="comma separated: word1, word2, phrase here"></textarea>
        <div class="pg-row"><input type="checkbox" id="pg-usevulgar"><label for="pg-usevulgar">Only messages with vulgar words (list below)</label></div>
        <select id="pg-tier">
          <option value="strong">Strength: Strong (profanity, slurs, direct insults, threats)</option>
          <option value="medium">Strength: Medium (+ rude phrases, annoyance, sexual terms)</option>
          <option value="everything">Strength: Everything (+ everyday words like weird, black, white, die)</option>
        </select>
        <textarea id="pg-vulgar"></textarea>
        <div class="pg-row"><input type="checkbox" id="pg-whole" checked><label for="pg-whole">Match whole words only</label></div>
        <div class="pg-row"><input type="checkbox" id="pg-pinned" checked><label for="pg-pinned">Keep pinned messages</label></div>
        <div style="color:#80848e;font-size:11px">If neither box is ticked, ALL your messages in the range are deleted.</div>

        <label>Speed</label>
        <select id="pg-speed">
          <option value="safe">Safe (slowest, least risk)</option>
          <option value="normal" selected>Normal</option>
          <option value="fast">Fast (more risk)</option>
        </select>

        <div class="pg-row" style="margin-top:10px"><input type="checkbox" id="pg-preview" checked><label for="pg-preview">Preview only (don't delete, just list matches)</label></div>

        <div class="pg-btns"><button id="pg-start">Start</button><button id="pg-stop">Stop</button></div>
        <div style="color:#80848e;font-size:11px;margin-top:8px">Running overnight? Keep this tab open in its own window (not minimized) and your computer awake.</div>
        <div id="pg-prog"></div>
        <div id="pg-log"></div>
      </div>`;
    document.body.appendChild(root);

    $ = (id) => document.getElementById(id);
    logEl = $('pg-log');
    progEl = $('pg-prog');
    const fillVulgar = () => { $('pg-vulgar').value = tierWords($('pg-tier').value).join(', '); };
    $('pg-tier').onchange = fillVulgar;
    fillVulgar();

    const toggle = () => {
      const p = $('pg-panel');
      p.style.display = p.style.display === 'block' ? 'none' : 'block';
    };
    $('pg-fab').onclick = toggle;

    // Also mount a button in Discord's top toolbar (same trick Undiscord uses)
    const tbBtn = document.createElement('div');
    tbBtn.id = 'pg-tb';
    tbBtn.title = 'Purge messages';
    tbBtn.textContent = '🧹';
    tbBtn.style.cssText = 'cursor:pointer;margin:0 8px;font-size:18px;user-select:none';
    tbBtn.onclick = toggle;
    const mountTb = () => {
      const bar = document.querySelector('#app-mount [class*="-toolbar"]');
      if (bar && !bar.contains(tbBtn)) bar.appendChild(tbBtn);
    };
    mountTb();
    setInterval(mountTb, 3000);

    /* ---- calendar ---- */
    const now = new Date();
    calState = { y: now.getFullYear(), m: now.getMonth(), start: null, end: null };
    $('pg-prev').onclick = () => { if (--calState.m < 0) { calState.m = 11; calState.y--; } renderCal(); };
    $('pg-next').onclick = () => { if (++calState.m > 11) { calState.m = 0; calState.y++; } renderCal(); };
    $('pg-clear').onclick = () => { calState.start = calState.end = null; renderCal(); };
    renderCal();

    $('pg-stop').onclick = () => {
      if (!state.running) return;
      state.stop = true;
      log('Stopping…');
      if (wake) wake();
    };
    $('pg-start').onclick = onStart;
  }

  function renderCal() {
    const { y, m, start, end } = calState;
    const grid = $('pg-grid');
    $('pg-title').textContent = new Date(y, m, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });
    grid.innerHTML = '';
    const add = (cls, txt) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; grid.appendChild(d); return d; };
    ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach((d) => add('pg-dow', d));
    for (let i = 0; i < new Date(y, m, 1).getDay(); i++) add('', '');
    const s = start?.getTime(), e = (end || start)?.getTime();
    for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
      const dt = new Date(y, m, d), t = dt.getTime();
      const el = add('pg-day', d);
      if (s != null && t >= s && t <= e) el.classList.add('in');
      if (t === s || t === e) el.classList.add('edge');
      el.onclick = () => {
        if (!calState.start || calState.end) { calState.start = dt; calState.end = null; }
        else if (dt < calState.start) { calState.start = dt; }
        else { calState.end = dt; }
        renderCal();
      };
    }
    $('pg-rangetxt').textContent = !start ? 'All time'
      : !end ? `${fmt(start)} (pick an end day, or leave for just this day)`
      : start.getTime() === end.getTime() ? fmt(start) : `${fmt(start)} → ${fmt(end)}`;
  }

  // Deleting for real takes a second click on Start within 10 seconds. (This replaces the old
  // confirm() pop-up: browsers can silently block repeated pop-ups, which made Start look dead.)
  let armed = null;
  const disarm = () => { armed = null; const b = $('pg-start'); if (b) b.textContent = 'Start'; };

  async function onStart() {
    if (state.running) { log(state.stop ? 'Still stopping. Try again in a few seconds.' : 'Already running.'); return; }
    const ctx = getContext();
    if (!ctx) { log('Open a server channel or DM first.'); return; }
    if (!getToken()) { log('Could not read your Discord token. Try reloading the page.'); return; }

    const opts = {
      ctx,
      scope: $('pg-scope').value,
      order: $('pg-order').value,
      start: calState.start,
      end: calState.end || calState.start,
      useKeywords: $('pg-usekw').checked,
      keywords: $('pg-kw').value.split(','),
      useVulgar: $('pg-usevulgar').checked,
      vulgar: $('pg-vulgar').value.split(','),
      wholeWord: $('pg-whole').checked,
      keepPinned: $('pg-pinned').checked,
      speed: $('pg-speed').value,
      preview: $('pg-preview').checked,
    };

    if (!opts.preview) {
      const sig = JSON.stringify([ctx, opts.scope, opts.order, +(opts.start || 0), +(opts.end || 0),
        opts.useKeywords, opts.keywords, opts.useVulgar, opts.vulgar, opts.wholeWord, opts.keepPinned, opts.speed]);
      if (!armed || armed.sig !== sig || Date.now() - armed.at > 10000) {
        armed = { sig, at: Date.now() };
        const range = opts.start ? `${fmt(opts.start)} → ${fmt(opts.end)}` : 'ALL TIME';
        const what = (opts.useKeywords || opts.useVulgar) ? 'matching messages' : 'ALL your messages';
        const where = ctx.isDM ? 'this DM' : opts.scope === 'guild' ? 'the entire server' : 'this channel';
        log(`About to permanently delete ${what}. Range: ${range}. Where: ${where}. Order: ${opts.order === 'oldest' ? 'oldest' : 'newest'} first.`);
        log('Click the button again within 10 seconds to confirm. This cannot be undone.');
        $('pg-start').textContent = 'Click again to confirm';
        setTimeout(() => { if (armed && Date.now() - armed.at >= 10000) disarm(); }, 10500);
        return;
      }
      disarm();
    }

    state.running = true; state.stop = false; state.extraDelay = 0;
    logEl.textContent = '';
    $('pg-start').disabled = true;
    try {
      const me = await api('/users/@me');
      if (!me.ok) throw new Error(`Could not load your account (HTTP ${me.status}).`);
      state.me = (await me.json()).id;
      await setupTimer();
      const awake = await keepAwake();
      log(`Overnight helpers: screen wake-lock ${awake ? 'on' : 'unavailable'}, background-safe timer ${worker ? 'on' : 'unavailable (keep this tab visible)'}.`);
      await run(opts);
    } catch (e) {
      if (e.message === 'stopped') log('Stopped.');
      else log('Error: ' + e.message);
    } finally {
      state.running = false;
      $('pg-start').disabled = false;
      releaseAwake();
    }
  }

  const boot = () => (document.body ? buildUI() : setTimeout(boot, 300));
  boot();
})();
