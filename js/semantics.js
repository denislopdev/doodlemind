/* Client-side diary analysis. No network, no API key. */
(function (global) {
  const STOP = new Set(
    ("a an the and or but if then so to of in on at for from with without into over after before " +
      "i me my we our you your it its this that these those is am are was were be been being " +
      "do does did doing have has had having will would can could should may might must " +
      "not no yes just really very too also still already about again more most some any " +
      "up down out off than as by there here what when where who why how all each every " +
      "get got make made want need like feel feeling today tonight yesterday tomorrow " +
      "thing things stuff lot lots maybe perhaps please thanks thank").split(/\s+/)
  );

  const THEMES = {
    kitchen: ["cook", "cooking", "bake", "baking", "bread", "sourdough", "recipe", "dinner", "lunch", "breakfast", "coffee", "tea", "meal", "kitchen", "soup", "cake", "oven", "flour", "tomato", "tomatoes", "food"],
    garden: ["garden", "plant", "plants", "soil", "seed", "seeds", "watering", "flower", "flowers", "balcony", "yard", "grow", "growing", "herb", "herbs"],
    home: ["home", "house", "room", "shelf", "clean", "cleaning", "apartment", "kitchen", "window", "door", "furniture", "laundry", "quiet", "morning"],
    people: ["mom", "dad", "mother", "father", "friend", "friends", "sister", "brother", "family", "call", "visit", "partner", "neighbor", "kid", "kids", "child"],
    work: ["work", "job", "meeting", "deadline", "boss", "email", "office", "client", "project", "shift", "career", "resume"],
    making: ["build", "make", "making", "sketch", "draw", "drawing", "wood", "wooden", "craft", "sew", "paint", "design", "prototype", "shelf", "weekend"],
    music: ["music", "song", "songs", "guitar", "piano", "sing", "practice", "album", "concert", "lyric", "lyrics"],
    body: ["sleep", "tired", "walk", "run", "rest", "health", "doctor", "sick", "stretch", "exercise", "headache", "breath"],
    feelings: ["sad", "happy", "anxious", "anxiety", "lonely", "grateful", "scared", "hope", "worry", "worried", "calm", "scattered", "overwhelmed", "peace", "joy"],
    learning: ["learn", "learning", "read", "reading", "book", "study", "course", "language", "practice", "notes", "class", "skill"],
    travel: ["trip", "travel", "train", "flight", "visit", "city", "map", "ticket", "vacation", "road"],
    money: ["money", "rent", "bill", "bills", "budget", "save", "saving", "pay", "cost", "cheap", "expensive"],
    plans: ["plan", "plans", "weekend", "soon", "later", "start", "finish", "remind", "remember", "list", "goal", "goals"]
  };

  const THEME_LABEL = {
    kitchen: "kitchen pages",
    garden: "garden notes",
    home: "around the house",
    people: "people I love",
    work: "work thoughts",
    making: "things to make",
    music: "songs and practice",
    body: "body and rest",
    feelings: "feelings",
    learning: "learning",
    travel: "elsewhere",
    money: "money worries",
    plans: "loose plans",
    misc: "odd scraps"
  };

  const WASH = {
    kitchen: "#f0c2a0",
    garden: "#b7d0b0",
    home: "#f0d48a",
    people: "#e7b0b4",
    work: "#b7cfe0",
    making: "#d2c0e0",
    music: "#b9ddd0",
    body: "#c9d7b8",
    feelings: "#e8a090",
    learning: "#c9c4ea",
    travel: "#b7cfe0",
    money: "#e6d3a4",
    plans: "#f0d48a",
    misc: "#f7edd6"
  };

  function stem(word) {
    return word
      .replace(/(ing|edly|edly|ies)$/i, "")
      .replace(/(ed|es|s)$/i, "")
      .replace(/([^aeiou])\1$/i, "$1");
  }

  function tokenize(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s']/g, " ")
      .split(/\s+/)
      .map((w) => w.replace(/^'+|'+$/g, ""))
      .filter((w) => w.length > 2 && !STOP.has(w));
  }

  function keywordsOf(text) {
    const counts = new Map();
    for (const raw of tokenize(text)) {
      const key = stem(raw);
      if (key.length < 3 || STOP.has(key)) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([word]) => word)
      .slice(0, 8);
  }

  function themeScores(text) {
    const tokens = tokenize(text).map(stem);
    const bag = new Set(tokens.concat(tokenize(text)));
    const scores = {};
    for (const [theme, words] of Object.entries(THEMES)) {
      const stems = new Set(words.map(stem));
      let score = 0;
      for (const s of stems) {
        if (bag.has(s) || tokens.includes(s)) score += 1;
      }
      if (score) scores[theme] = score;
    }
    return scores;
  }

  const THEME_PRIORITY = ["people", "feelings", "music", "kitchen", "garden", "making", "learning", "body", "travel", "money", "work", "home", "plans"];

  function primaryTheme(scores) {
    let best = "misc";
    let value = 0;
    for (const theme of THEME_PRIORITY) {
      const score = (scores && scores[theme]) || 0;
      if (score > value) {
        best = theme;
        value = score;
      }
    }
    for (const [theme, score] of Object.entries(scores || {})) {
      if (score > value) {
        best = theme;
        value = score;
      }
    }
    return best;
  }

  function analyze(text) {
    const keywords = keywordsOf(text);
    const themes = themeScores(text);
    const theme = primaryTheme(themes);
    return {
      keywords,
      themes,
      theme,
      themeLabel: THEME_LABEL[theme] || THEME_LABEL.misc,
      wash: WASH[theme] || WASH.misc
    };
  }

  function overlap(a, b) {
    const setB = new Set(b);
    return a.filter((item) => setB.has(item));
  }

  function themeCosine(a, b) {
    const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (const key of keys) {
      const va = a[key] || 0;
      const vb = b[key] || 0;
      dot += va * vb;
      na += va * va;
      nb += vb * vb;
    }
    if (!na || !nb) return 0;
    return dot / Math.sqrt(na * nb);
  }

  function relate(note, other) {
    const shared = overlap(note.keywords || [], other.keywords || []);
    const union = new Set([...(note.keywords || []), ...(other.keywords || [])]);
    const jaccard = union.size ? shared.length / union.size : 0;
    const theme = themeCosine(note.themes, other.themes);
    const sameTheme = note.theme && note.theme === other.theme && note.theme !== "misc" ? 0.18 : 0;
    const score = jaccard * 0.62 + theme * 0.38 + sameTheme + Math.min(shared.length, 3) * 0.08;
    return { score, shared, theme };
  }

  function findRelated(note, notes, limit) {
    return notes
      .filter((other) => other.id !== note.id)
      .map((other) => ({ other, ...relate(note, other) }))
      .filter((row) => row.score >= 0.2 || row.shared.length > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit || 5);
  }

  function linkReason(note, other, shared) {
    if (shared && shared.length) return shared.slice(0, 2).join(" · ");
    if (note.theme && note.theme === other.theme && note.theme !== "misc") {
      return THEME_LABEL[note.theme] || note.theme;
    }
    return "related";
  }

  function combineText(a, b) {
    const shared = overlap(a.keywords || [], b.keywords || []);
    const theme = a.theme === b.theme ? a.themeLabel : "two nearby thoughts";
    const bridge = shared.length ? ` They share ${shared.slice(0, 3).join(", ")}.` : "";
    return `Woven together: ${trimSentence(a.text)} + ${trimSentence(b.text)}. A thread of ${theme}.${bridge}`;
  }

  function projectTitle(note) {
    const words = String(note.text || "")
      .replace(/[^\w\s']/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 6);
    const title = words.join(" ") || "Untitled project";
    return title.charAt(0).toUpperCase() + title.slice(1);
  }

  function trimSentence(text) {
    const clean = String(text || "").trim().replace(/\s+/g, " ");
    return clean.length > 72 ? clean.slice(0, 69) + "…" : clean;
  }

  function clusterNotes(notes, links) {
    const parent = new Map(notes.map((n) => [n.id, n.id]));
    function find(id) {
      while (parent.get(id) !== id) {
        parent.set(id, parent.get(parent.get(id)));
        id = parent.get(id);
      }
      return id;
    }
    function union(a, b) {
      const pa = find(a);
      const pb = find(b);
      if (pa !== pb) parent.set(pa, pb);
    }
    for (const link of links) union(link.a, link.b);
    const groups = new Map();
    for (const note of notes) {
      const root = find(note.id);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(note);
    }
    return [...groups.values()].map((members) => {
      const themeCount = {};
      for (const member of members) {
        themeCount[member.theme] = (themeCount[member.theme] || 0) + 1;
      }
      const theme = primaryTheme(themeCount);
      return {
        id: members.map((m) => m.id).sort().join("-"),
        members,
        theme,
        label: THEME_LABEL[theme] || THEME_LABEL.misc,
        wash: WASH[theme] || WASH.misc
      };
    });
  }

  global.DoodleSemantics = {
    analyze,
    findRelated,
    linkReason,
    combineText,
    projectTitle,
    clusterNotes,
    THEME_LABEL,
    WASH
  };
})(window);
