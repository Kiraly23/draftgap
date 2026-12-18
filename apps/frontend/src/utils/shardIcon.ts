const STATMODS =
    "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/statmods";

// Shards whose icon file does not follow their key
const ICON_NAMES: Record<string, string> = {
    health: "healthplus",
    tenacityandslowresist: "tenacity",
};

/** Icon of a stat shard, from its key (e.g. "AdaptiveForce"). */
export function shardIconUrl(key: string) {
    const name = key.toLowerCase();
    return `${STATMODS}/statmods${ICON_NAMES[name] ?? name}icon.png`;
}
