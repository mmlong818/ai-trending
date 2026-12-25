// lib/hn.mjs — Hacker News 热度信号(HN Algolia Search API,免费、无需 Key)
// 用仓库名在 HN 上找该项目的讨论帖,取点数最高的一条,作为"社区注意力"第二信号源。
//
// 仓库名常是普通英文词(pi / skills / horizon / orca…),只按标题匹配会大量误伤
// (如 pi 命中 "Raspberry Pi 400"、skills 命中 "…software skills: study"),所以必须有链接佐证:
//   强证据:帖子链接直指该仓库(github.com/owner/repo)
//   中证据:标题含仓库名整词,且帖子链接与仓库官网同域
// 另设最低门槛(点数或评论数),零星几个点的帖子不算信号。
// 返回 null 表示 HN 上没有可信的匹配(宁缺毋滥,不做模糊噪声)。

const HN_API = "https://hn.algolia.com/api/v1/search";
const MIN_POINTS = 10;
const MIN_COMMENTS = 5;

const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 取 URL 的主机名(去 www.)和小写路径
function splitUrl(u) {
  if (!u) return null;
  try {
    const x = new URL(u);
    return {
      host: x.hostname.replace(/^www\./, "").toLowerCase(),
      path: x.pathname.replace(/^\/+|\/+$/g, "").toLowerCase(),
    };
  } catch {
    return null;
  }
}

// 标题里的仓库名必须是独立整词(避免 orca 命中 OrcaSlicer 这类子串)
function titleHasWord(title, short) {
  return new RegExp(`(^|[^a-z0-9])${escapeRe(short)}([^a-z0-9]|$)`, "i").test(title || "");
}

export async function hnLookup(fullName, homepage = null) {
  const [owner, short = ""] = (fullName || "").split("/");
  const nq = norm(short);
  if (!nq || nq.length < 2) return null;

  const url = `${HN_API}?query=${encodeURIComponent(short)}&tags=story&hitsPerPage=30`;
  const res = await fetch(url, { headers: { "User-Agent": "ai-trending-daily" } });
  if (!res.ok) throw new Error(`HN API ${res.status}`);
  const data = await res.json();

  const repoPath = `${owner}/${short}`.toLowerCase();
  const homeHost = homepage ? splitUrl(homepage)?.host : null;

  let best = null;
  for (const h of data.hits || []) {
    const title = h.title || h.story_title || "";
    const link = h.url || h.story_url || "";
    const points = h.points ?? h.story_points ?? 0;
    const comments = h.num_comments ?? h.story_comment_count ?? 0;
    if (points < MIN_POINTS && comments < MIN_COMMENTS) continue;

    const u = splitUrl(link);
    const pointsToRepo = !!u && u.host === "github.com" && u.path === repoPath;
    if (!pointsToRepo) {
      if (!titleHasWord(title, short)) continue;
      const sameSite = !!u && !!homeHost && u.host === homeHost;
      if (!sameSite) continue;
    }

    if (!best || points > best.points) {
      best = {
        points,
        comments,
        hn_url: `https://news.ycombinator.com/item?id=${h.objectID}`, // 讨论帖本身
        hn_story_url: link || null, // 帖子指向的外链
        hn_title: title,
      };
    }
  }
  if (!best) return null;
  return {
    hn_points: best.points,
    hn_comments: best.comments,
    hn_url: best.hn_url,
    hn_story_url: best.hn_story_url,
    hn_title: best.hn_title,
  };
}
