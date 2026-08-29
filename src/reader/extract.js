/**
 * Lecteur — extraction de l'article.
 *
 * Chaîne : clone du document → réparation des images différées → Readability →
 * assainissement → fragment DOM prêt à insérer.
 *
 * On travaille sur un clone : la page d'origine ne doit jamais être modifiée,
 * puisque l'utilisateur y revient en fermant le lecteur. Le clone conserve
 * l'URL du document, donc Readability résout correctement les liens relatifs.
 */
(() => {
  "use strict";
  if (window.__dcExtract) return;

  /* Attributs de lazy-loading que Readability ne rattrape pas : il ne reconnaît
     une URL d'image qu'à son extension (.jpg/.png/.webp), ce qui rate les CDN
     qui servent en query-string, ainsi que .avif et .gif. */
  const LAZY_SRC = [
    "data-src",
    "data-lazy-src",
    "data-original",
    "data-hi-res-src",
    "data-actualsrc",
    "data-echo",
  ];
  const LAZY_SRCSET = ["data-srcset", "data-lazy-srcset", "data-original-set"];

  const PLACEHOLDER = /^data:image\/(gif|svg\+xml|png);/i;
  const URL_LIKE = /^(https?:\/\/|\/\/|\/|\.{1,2}\/)/i;

  /** Éléments qu'on ne laisse jamais entrer dans le lecteur. */
  const BLOCKED = new Set([
    "SCRIPT", "STYLE", "LINK", "OBJECT", "EMBED", "APPLET", "BASE", "META",
    "FORM", "INPUT", "BUTTON", "SELECT", "TEXTAREA", "NOSCRIPT", "TEMPLATE",
    "DIALOG", "AUDIO",
  ]);

  /** Seuls ces hôtes ont le droit de rester en <iframe> (lecteurs vidéo). */
  const VIDEO_HOSTS = new Set([
    "youtube.com", "www.youtube.com",
    "youtube-nocookie.com", "www.youtube-nocookie.com",
    "youtu.be", "www.youtu.be",
    "player.vimeo.com",
    "dailymotion.com", "www.dailymotion.com", "geo.dailymotion.com",
    "ina.fr", "www.ina.fr",
    "arte.tv", "www.arte.tv",
    "w.soundcloud.com",
    "open.spotify.com",
  ]);

  /**
   * Comparaison sur l'hôte analysé, et non par recherche de motif : une regexp
   * non ancrée laisserait passer `https://pisteur.example/x//youtube.com/`,
   * c'est-à-dire exactement le cadre tiers que la liste blanche existe pour
   * écarter.
   */
  function isVideoEmbed(src) {
    try {
      const url = new URL(src, document.baseURI);
      return (
        (url.protocol === "https:" || url.protocol === "http:") &&
        VIDEO_HOSTS.has(url.hostname.toLowerCase())
      );
    } catch {
      return false;
    }
  }

  const SAFE_SCHEMES = new Set(["http:", "https:", "mailto:", "tel:", "ftp:"]);

  /**
   * Liste blanche de schémas, sur une valeur d'abord débarrassée de ses
   * caractères de contrôle : Chrome les retire *n'importe où* dans une URL
   * avant de l'analyser, si bien qu'un `href="jav&#9;ascript:…"` s'exécute
   * alors qu'une simple recherche du mot « javascript » en tête ne voit rien.
   *
   * @param {boolean} allowInlineImage `data:image/…` n'a de sens que pour la
   *   source d'une image ; un SVG chargé ainsi n'exécute pas ses scripts.
   */
  function isSafeUrl(raw, allowInlineImage) {
    const value = raw.replace(/[\u0000-\u0020]/g, "");
    const scheme = value.match(/^([a-z][a-z0-9+.-]*:)/i);
    if (!scheme) return true; // relative, ancre, protocol-relative
    if (SAFE_SCHEMES.has(scheme[1].toLowerCase())) return true;
    return allowInlineImage && /^data:image\//i.test(value);
  }

  /* Habillage de navigation à retirer avant l'analyse. Readability écarte déjà
     la plupart des blocs de ce type, mais quand ils sont *imbriqués dans* le
     contenu il les fait tomber avec ce qui les entoure : les liens
     « [modifier] » de Wikipédia, par exemple, donnent aux blocs de titre une
     densité de liens telle que les titres de section disparaissent tous. */
  const CHROME = [
    "nav",
    '[role="navigation"]',
    '[role="search"]',
    ".mw-editsection",
    ".mw-jump-link",
    // Bandeaux de maintenance et boîtes de navigation MediaWiki, mêmes classes
    // dans toutes les langues.
    ".ambox",
    // .metadata seul est une classe de thème courante (WordPress et bien
    // d'autres l'emploient pour la signature ou la date) : la restreindre au
    // contenu MediaWiki, sous peine d'amputer de vrais articles.
    ".mw-parser-output .metadata",
    ".bandeau-container",
    ".navbox",
  ].join(",");

  function stripChrome(doc) {
    for (const el of doc.querySelectorAll(CHROME)) el.remove();
  }

  const HIDDEN_MARK = "data-dc-hidden";

  /* Jamais rendues, mais à laisser en place : Readability y lit les métadonnées
     de l'article (le JSON-LD, d'où viennent le titre, l'auteur et le nom du
     site, vit dans un <script> du corps de page sur bien des journaux). Elle
     fait elle-même le ménage ensuite. */
  const NEVER_HIDDEN = new Set([
    "BR", "SCRIPT", "STYLE", "LINK", "META", "NOSCRIPT", "TEMPLATE",
  ]);

  /**
   * Repère dans le document *vivant* tout ce qui n'est pas rendu à l'écran :
   * menus dépliants repliés, modales d'abonnement, onglets inactifs, contenu
   * de <template>. Readability travaille sur un clone détaché, sans mise en
   * page, et ne peut donc pas faire la différence — c'est ainsi que le menu
   * burger du Monde se retrouve au milieu de l'article.
   *
   * Deux temps volontairement séparés : on ne lit que la géométrie pendant le
   * parcours, on ne marque qu'ensuite. Écrire un attribut en cours de lecture
   * invaliderait la mise en page à chaque nœud et rendrait le parcours
   * quadratique.
   *
   * @returns {Element[]} les éléments marqués, à démarquer après le clonage.
   */
  function markHidden() {
    if (!document.body) return [];

    const hidden = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode(el) {
        // getClientRects() vide sert de premier tri, très bon marché. On
        // confirme ensuite au style calculé : sous content-visibility:auto, un
        // paragraphe légitime encore loin sous la ligne de flottaison n'a pas
        // non plus de rectangle, et le supprimer amputerait l'article.
        if (!NEVER_HIDDEN.has(el.tagName) && el.getClientRects().length === 0) {
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") {
            hidden.push(el);
            return NodeFilter.FILTER_REJECT; // inutile de descendre plus bas
          }
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (walker.nextNode()) {
      /* le filtre fait tout le travail */
    }

    for (const el of hidden) el.setAttribute(HIDDEN_MARK, "");
    return hidden;
  }

  function promoteLazyImages(doc) {
    for (const img of doc.querySelectorAll("img")) {
      const src = img.getAttribute("src");
      const isPlaceholder =
        !src || (PLACEHOLDER.test(src) && src.length < 512);

      if (isPlaceholder) {
        for (const name of LAZY_SRC) {
          const value = (img.getAttribute(name) || "").trim();
          if (value && URL_LIKE.test(value)) {
            img.setAttribute("src", value);
            break;
          }
        }
      }

      if (!(img.getAttribute("srcset") || "").trim()) {
        for (const name of LAZY_SRCSET) {
          const value = (img.getAttribute(name) || "").trim();
          if (value) {
            img.setAttribute("srcset", value);
            break;
          }
        }
      }
    }
  }

  function sanitize(root) {
    const doomed = [];
    const walker = root.ownerDocument.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT
    );

    while (walker.nextNode()) {
      const el = walker.currentNode;
      const tag = el.tagName.toUpperCase();

      if (tag === "IFRAME") {
        if (!isVideoEmbed(el.getAttribute("src") || "")) {
          doomed.push(el);
          continue;
        }
        // srcdoc l'emporte sur src : sans cela un cadre à l'adresse permise
        // afficherait tout autre chose que la vidéo attendue.
        el.removeAttribute("srcdoc");
      } else if (BLOCKED.has(tag)) {
        doomed.push(el);
        continue;
      }

      // Une image en loading="lazy" ne se charge jamais dans le lecteur : elle
      // vit désormais dans un conteneur de défilement imbriqué sous un hôte en
      // position:fixed, et Chrome n'y réévalue pas le chargement différé — même
      // en plein milieu de l'écran, elle reste vide. Or le chargement différé
      // est aujourd'hui la norme (WordPress l'ajoute d'office).
      if (tag === "IMG") el.removeAttribute("loading");

      const inlineImageOk = tag === "IMG" || tag === "SOURCE";

      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on")) {
          el.removeAttribute(attr.name);
        } else if (name === "style") {
          // Le lecteur impose sa propre mise en forme, et un style en ligne
          // peut poser un position:fixed qui recouvre jusqu'au bouton fermer.
          el.removeAttribute(attr.name);
        } else if (
          (name === "href" || name === "src" || name === "xlink:href") &&
          !isSafeUrl(attr.value, inlineImageOk)
        ) {
          el.removeAttribute(attr.name);
        }
      }
    }

    for (const el of doomed) el.remove();
  }

  /**
   * Retire le nom du site accolé au titre (« Titre — Le Monde »). Readability
   * gère déjà « | » et « - » ; l'em-dash et le point médian lui échappent.
   */
  function trimSiteSuffix(title, siteName) {
    const match = title.match(/^(.{15,}?)\s+[–—|·•]\s+(.{2,40})$/);
    if (!match) return title;

    const tail = match[2].trim().toLowerCase();
    const host = location.hostname.replace(/^www\./, "").split(".")[0];
    const known = [siteName, host]
      .filter(Boolean)
      .map((t) => t.trim().toLowerCase());

    const isSite = known.some((c) => c && (tail === c || tail.includes(c) || c.includes(tail)));
    return isSite ? match[1].trim() : title;
  }

  const normalizeTitle = (text) =>
    text.replace(/\s+/g, " ").replace(/[«»""'']/g, '"').trim().toLowerCase();

  /**
   * Retire le titre en tête de corps d'article quand il redit celui qu'on
   * affiche déjà dans l'en-tête. Readability fait déjà ce ménage, mais rate
   * les cas où ponctuation ou espaces diffèrent (et il transforme tout h1 en
   * h2, donc on cherche les deux). On ne supprime que sur correspondance de
   * texte : jamais un intertitre légitime.
   */
  function dropDuplicateHeading(root, title) {
    if (!title) return;

    const heading = root.querySelector("h1, h2, h3");
    if (!heading) return;

    let preceding = 0;
    for (let el = heading; el && el !== root; el = el.parentElement) {
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) {
        preceding++;
      }
    }
    if (preceding > 1) return;

    const a = normalizeTitle(heading.textContent);
    const b = normalizeTitle(title);
    const same =
      a === b || (a.length > 12 && (a.startsWith(b) || b.startsWith(a)));
    if (a && same) heading.remove();
  }

  /**
   * Remonte le JSON-LD niché sous un conteneur masqué avant que celui-ci ne
   * soit supprimé. NEVER_HIDDEN ne protège que les balises que le parcours
   * atteint : sous un `<div style="display:none">`, tournure très répandue, la
   * branche entière est écartée d'un bloc et l'auteur repart avec elle.
   */
  function rescueMetadata(clone) {
    const buried = clone.querySelectorAll(
      `[${HIDDEN_MARK}] script[type="application/ld+json"]`
    );
    for (const script of buried) clone.body.appendChild(script);
  }

  /**
   * @returns {{title:string, byline:string, siteName:string, lang:string,
   *            dir:string, length:number, content:DocumentFragment} | null}
   */
  window.__dcExtract = function extract() {
    // Garde-fou amont : sur une page sans texte suivi (application web, page
    // de résultats, formulaire) on s'arrête avant de cloner tout le document.
    // Le test reste volontairement permissif — refuser un vrai article serait
    // bien plus gênant qu'ouvrir le lecteur sur une page de sommaire.
    try {
      if (!isProbablyReaderable(document)) return null;
    } catch {
      /* pas bloquant : on tente l'extraction quand même */
    }

    let article = null;
    const marked = markHidden();
    try {
      const clone = document.cloneNode(true);
      rescueMetadata(clone);
      for (const el of clone.querySelectorAll(`[${HIDDEN_MARK}]`)) el.remove();
      stripChrome(clone);
      promoteLazyImages(clone);
      article = new Readability(clone, { keepClasses: false }).parse();
    } catch (err) {
      console.warn("[Lecteur] échec de l'extraction :", err);
      return null;
    } finally {
      for (const el of marked) el.removeAttribute(HIDDEN_MARK);
    }

    if (!article || !article.content) return null;
    if ((article.textContent || "").trim().length < 250) return null;

    const parsed = new DOMParser().parseFromString(article.content, "text/html");
    sanitize(parsed.body);

    const siteName = (
      article.siteName || location.hostname.replace(/^www\./, "")
    ).trim();
    const title = trimSiteSuffix(
      (article.title || document.title || "").trim(),
      article.siteName
    );
    dropDuplicateHeading(parsed.body, title);

    // adoptNode (et non importNode) : le nœud est *déplacé* hors du document
    // parsé, donc la boucle progresse.
    const fragment = document.createDocumentFragment();
    while (parsed.body.firstChild) {
      fragment.appendChild(document.adoptNode(parsed.body.firstChild));
    }

    return {
      title,
      byline: (article.byline || "").trim(),
      siteName,
      lang: article.lang || document.documentElement.lang || "",
      dir: article.dir || document.documentElement.dir || "ltr",
      length: article.length || 0,
      content: fragment,
    };
  };
})();
