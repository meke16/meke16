// Fetches the last year of GitHub contributions and writes:
//   assets/contributions.json        read by https://cherinet.me
//   assets/contributions-{light,dark}.svg   the 3D graph in the README
// Run by .github/workflows/contributions.yml. Needs GITHUB_TOKEN; no packages.
import { mkdirSync, writeFileSync } from "node:fs";

const LOGIN = process.env.PROFILE_LOGIN || "meke16";

async function fetchDays() {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json", "User-Agent": LOGIN },
    body: JSON.stringify({
      query: `query($login: String!) { user(login: $login) { contributionsCollection { contributionCalendar {
        totalContributions weeks { contributionDays { date contributionCount } } } } } }`,
      variables: { login: LOGIN },
    }),
  });
  const body = await res.json();
  const calendar = body?.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar) throw new Error(`GitHub API: ${res.status} ${JSON.stringify(body.errors || body)}`);
  return { total: calendar.totalContributions, days: calendar.weeks.flatMap((w) => w.contributionDays) };
}

function summarize({ total, days }) {
  const counts = days.map((d) => d.contributionCount);
  let longest = 0;
  let run = 0;
  for (const c of counts) longest = Math.max(longest, (run = c ? run + 1 : 0));
  // Today may simply not have started yet, so it doesn't break the streak.
  let current = 0;
  let i = counts.length - 1;
  if (!counts[i]) i -= 1;
  while (i >= 0 && counts[i]) { current += 1; i -= 1; }
  const best = Math.max(...counts);
  return {
    login: LOGIN,
    start: days[0].date, // always a Sunday: index / 7 is the week, index % 7 the weekday
    end: days.at(-1).date,
    total,
    activeDays: counts.filter(Boolean).length,
    currentStreak: current,
    longestStreak: longest,
    best: { count: best, date: days[counts.indexOf(best)].date },
    counts,
  };
}

// ── Isometric drawing ────────────────────────────────────────
const THEMES = {
  light: { text: "#201f1d", muted: "#69655d", accent: "#d63a00", zero: ["#e9e6e0", "#d8d4cc", "#cdc8bf"],
    levels: [["#ffc9b3", "#eba98f", "#dc967b"], ["#ff9a72", "#e57d54", "#d06a42"], ["#ff6a33", "#dc4f1a", "#bd3f10"], ["#e63e00", "#b83200", "#942800"]] },
  dark: { text: "#f2f0ec", muted: "#a09b92", accent: "#ff6a33", zero: ["#2b2a28", "#201f1e", "#191817"],
    levels: [["#6b2f1a", "#522313", "#421c0f"], ["#a8431c", "#813314", "#69290f"], ["#e0531c", "#ad3f14", "#8d320f"], ["#ff7a45", "#d4531f", "#ad4117"]] },
};
const A = 15; // half tile width
const B = 7; // half tile depth
const MAX_H = 120;

const day = (iso, opts) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });

function draw(data, theme) {
  const t = THEMES[theme];
  const weeks = Math.ceil(data.counts.length / 7);
  const left = 7 * A + 10;
  const top = MAX_H + 14;
  const width = (weeks + 7) * A + 20;
  const height = top + (weeks + 7) * B + 20;
  const face = (pts, fill) => `<path d="M${pts.map((p) => p.map((n) => +n.toFixed(1)).join(" ")).join("L")}Z" fill="${fill}"/>`;

  const groups = [];
  for (let w = 0; w < weeks; w += 1) {
    let bars = "";
    for (let d = 0; d < 7 && w * 7 + d < data.counts.length; d += 1) {
      const count = data.counts[w * 7 + d];
      const ratio = Math.sqrt(count / (data.best.count || 1)); // keeps quiet days visible next to huge ones
      const [cTop, cLeft, cRight] = count ? t.levels[Math.min(3, Math.floor(ratio * 4))] : t.zero;
      const h = count ? 5 + ratio * (MAX_H - 5) : 2;
      const x = left + (w - d) * A;
      const y = top + (w + d) * B;
      const a = A - 1;
      const b = B * (a / A);
      bars += face([[x - a, y - h], [x, y + b - h], [x, y + b], [x - a, y]], cLeft)
        + face([[x + a, y - h], [x, y + b - h], [x, y + b], [x + a, y]], cRight)
        + face([[x, y - b - h], [x + a, y - h], [x, y + b - h], [x - a, y - h]], cTop);
    }
    groups.push(`<g class="w" style="animation-delay:${w * 18}ms">${bars}</g>`);
  }

  const n = (v) => v.toLocaleString("en-US");
  const stat = (x, y, value, label, anchor) =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" class="v">${value}</text><text x="${x}" y="${y + 22}" text-anchor="${anchor}" class="l">${label}</text>`;
  const range = `${day(data.start, { month: "short", year: "numeric" })} to ${day(data.end, { month: "short", year: "numeric" })}`;
  const R = width - 14;
  const bottom = height - 40;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="t">
<title id="t">${n(data.total)} GitHub contributions by ${data.login}, ${range}</title>
<style>
text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
.v{font-size:30px;font-weight:700;fill:${t.text}}.big{font-size:52px;font-weight:800;fill:${t.accent}}.l{font-size:15px;fill:${t.muted}}
.w{animation:rise .7s cubic-bezier(.2,.8,.3,1) backwards}@keyframes rise{from{opacity:0;transform:translateY(26px)}}
@media (prefers-reduced-motion:reduce){.w{animation:none}}
</style>
${groups.join("\n")}
<text x="${R}" y="52" text-anchor="end" class="big">${n(data.total)}</text>
<text x="${R}" y="78" text-anchor="end" class="l">contributions, ${range}</text>
${stat(14, bottom, n(data.longestStreak), "day longest streak", "start")}
${stat(174, bottom, n(data.activeDays), "active days", "start")}
${stat(14, bottom - 72, n(data.best.count), `on the best day, ${day(data.best.date, { month: "short", day: "numeric" })}`, "start")}
</svg>
`;
}

const data = summarize(await fetchDays());
mkdirSync("assets", { recursive: true });
writeFileSync("assets/contributions.json", `${JSON.stringify(data)}\n`);
for (const theme of Object.keys(THEMES)) writeFileSync(`assets/contributions-${theme}.svg`, draw(data, theme));
console.log(`${data.total} contributions, ${data.start} to ${data.end}`);
