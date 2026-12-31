// Only /community/* is routed here. All replay assets bypass Workers.
const eligible = new Set(/*RACES*/ []);
function reply(value, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/community/")) return env.ASSETS.fetch(req);
    const votes = url.pathname === "/community/votes";
    if (!votes && url.pathname !== "/community/coffee")
      return new Response(null, { status: 404 });
    const db = env.COMMUNITY;
    try {
      if (req.method === "GET" && votes) {
        const { results } = await db
          .prepare("SELECT race,votes FROM requests WHERE votes>0")
          .all();
        return reply(
          Object.fromEntries(
            results
              .filter((x) => eligible.has(x.race))
              .map((x) => [x.race, x.votes]),
          ),
        );
      }
      if (req.method !== "POST") return reply(null, 405);
      if (
        req.headers.get("Origin") !== url.origin ||
        req.headers.get("X-LapRewind") !== "library"
      )
        return reply(null, 403);
      if (!votes) {
        await db
          .prepare(
            "INSERT INTO coffee_clicks(day,clicks) VALUES(date('now'),1) ON CONFLICT(day) DO UPDATE SET clicks=clicks+1",
          )
          .run();
        return new Response(null, { status: 204 });
      }
      if (Number(req.headers.get("Content-Length") || 0) > 256)
        return reply(null, 413);
      const body = await req.text();
      if (body.length > 256) return reply(null, 413);
      const { race, voter } = JSON.parse(body) ?? {};
      if (
        !eligible.has(race) ||
        typeof voter !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
          voter,
        )
      )
        return reply(null, 400);
      // D1 batches are transactional. Repeating a choice never adds another vote.
      const result = await db.batch([
        db
          .prepare(
            "UPDATE requests SET votes=votes-1 WHERE race=(SELECT race FROM ballots WHERE voter=?) AND race<>?",
          )
          .bind(voter, race),
        db
          .prepare(
            "INSERT INTO requests(race,votes) SELECT ?,1 WHERE NOT EXISTS (SELECT 1 FROM ballots WHERE voter=? AND race=?) ON CONFLICT(race) DO UPDATE SET votes=votes+1",
          )
          .bind(race, voter, race),
        db
          .prepare(
            "INSERT INTO ballots(voter,race) VALUES(?,?) ON CONFLICT(voter) DO UPDATE SET race=excluded.race WHERE race<>excluded.race",
          )
          .bind(voter, race),
        db.prepare("SELECT race,votes FROM requests WHERE votes>0"),
      ]);
      return reply(
        Object.fromEntries(
          result[3].results
            .filter((x) => eligible.has(x.race))
            .map((x) => [x.race, x.votes]),
        ),
      );
    } catch (error) {
      return reply(null, error instanceof SyntaxError ? 400 : 503);
    }
  },
};
