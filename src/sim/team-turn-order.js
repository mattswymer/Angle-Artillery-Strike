(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.TeamTurnOrder = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function flipCoin(random = Math.random) {\n    if (typeof random !== "function") throw new TypeError("Coin flip requires a random function");\n    return random() < 0.5 ? 0 : 1;\n  }\n\n  function create(teams, firstTeam = 0) {
    if (!Array.isArray(teams) || teams.length !== 2 ||
        teams.some(team => !Array.isArray(team))) {
      throw new TypeError("TeamTurnOrder requires exactly two team rosters");
    }
    const cursors = [-1, -1];
    let activeTeam = firstTeam === 1 ? 1 : 0;

    function nextLiving(team) {
      const roster = teams[team];
      for (let offset = 1; offset <= roster.length; offset++) {
        const index = (cursors[team] + offset) % roster.length;
        if (!roster[index].eliminated) {
          cursors[team] = index;
          activeTeam = team;
          return roster[index];
        }
      }
      return null;
    }

    return {
      start() {
        return nextLiving(activeTeam);
      },
      advance() {
        const opposingTeam = 1 - activeTeam;
        // A team with no survivors has lost; do not skip its turn and let
        // the winning team take consecutive turns.
        return nextLiving(opposingTeam);
      },
      get activeTeam() { return activeTeam; }
    };
  }

  return { create, flipCoin };
});
