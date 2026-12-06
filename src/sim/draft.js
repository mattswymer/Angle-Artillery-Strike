(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.Draft = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function create({ roster, picksPerTeam = 4, firstTeam = 0, random = Math.random } = {}) {
    const teamPicks = Array.isArray(picksPerTeam) ? picksPerTeam.slice(0, 2) : [picksPerTeam, picksPerTeam];
    if (!Array.isArray(roster) || teamPicks.length !== 2 ||
        teamPicks.some(count => !Number.isInteger(count) || count < 1) ||
        roster.length < teamPicks[0] + teamPicks[1]) {
      throw new TypeError("Draft requires enough roster entries and a positive pick count for each team");
    }
    if (typeof random !== "function") throw new TypeError("Draft requires a random function");

    const ids = roster.map(character => character && character.id);
    if (ids.some(id => id === undefined || id === null || id === "") ||
        new Set(ids).size !== ids.length) {
      throw new TypeError("Every roster entry must have a unique, non-empty id");
    }

    const first = firstTeam === 1 ? 1 : 0;
    const second = 1 - first;
    const order = [];
    for (let round = 0; round < Math.max(...teamPicks); round++) {
      const firstPick = round % 2 === 0 ? first : second;
      const secondPick = 1 - firstPick;
      if (round < teamPicks[firstPick]) order.push(firstPick);
      if (round < teamPicks[secondPick]) order.push(secondPick);
    }

    const teams = [[], []];
    const available = new Map(roster.map(character => [character.id, character]));
    let cursor = 0;

    function currentTeam() {
      return cursor < order.length ? order[cursor] : null;
    }

    function choose(characterId) {
      const team = currentTeam();
      if (team === null) throw new Error("The draft is already complete");
      const character = available.get(characterId);
      if (!character) throw new Error("That character is unavailable or already drafted");
      teams[team].push(character);
      available.delete(characterId);
      cursor++;
      return character;
    }

    function chooseRandom() {
      const options = Array.from(available.values());
      if (!options.length) throw new Error("No characters remain");
      const index = Math.min(options.length - 1, Math.floor(random() * options.length));
      return choose(options[index].id);
    }

    function chooseCpu() {
      const team = currentTeam();
      if (team === null) throw new Error("The draft is already complete");
      const composition = new Map();
      for (const character of teams[team]) {
        const archetype = character.archetype || "generalist";
        composition.set(archetype, (composition.get(archetype) || 0) + 1);
      }
      const candidates = Array.from(available.values());
      candidates.sort((a, b) => {
        const aCount = composition.get(a.archetype || "generalist") || 0;
        const bCount = composition.get(b.archetype || "generalist") || 0;
        return aCount - bCount || String(a.id).localeCompare(String(b.id));
      });
      const bestCount = composition.get(candidates[0].archetype || "generalist") || 0;
      const balanced = candidates.filter(character =>
        (composition.get(character.archetype || "generalist") || 0) === bestCount
      );
      const index = Math.min(balanced.length - 1, Math.floor(random() * balanced.length));
      return choose(balanced[index].id);
    }

    function finishRandom() {
      while (cursor < order.length) chooseRandom();
      return getState();
    }

    function getState() {
      return {
        complete: cursor >= order.length,
        currentTeam: currentTeam(),
        pickNumber: cursor + 1,
        totalPicks: order.length,
        teams: teams.map(team => team.slice()),
        available: Array.from(available.values())
      };
    }

    return {
      pick: choose,
      pickRandom: chooseRandom,
      pickCpu: chooseCpu,
      finishRandom,
      getState,
      get currentTeam() { return currentTeam(); },
      get complete() { return cursor >= order.length; }
    };
  }

  return { create };
});
