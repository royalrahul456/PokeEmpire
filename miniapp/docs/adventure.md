# Trainer features

Open the Pokédex from Home or the collection switcher. The species sheet uses the highest-level owned copy for individual values. Open a specific collection entry to compare duplicates. The index covers National IDs 1–1025. Generation, evolution parent, abilities and hidden abilities in `src/lib/speciesFacts.json` come from the [PokéAPI CSV dataset](https://github.com/PokeAPI/pokeapi/tree/master/data/v2/csv). Rows use the National ID minus one as their index.

Profile settings sync when changed from the profile tab. The client requests the latest settings on focus and every 30 seconds while the profile is visible. A trainer can opt into a public card for other signed-in trainers. Only the selected title, cover, guild, favorite species and earned badges are shown in addition to existing search results. Sound and display preferences apply to this browser. Music and ambience start at zero. Fullscreen is available in supported Telegram clients.

The authenticated friends and guild board routes initialize `miniapp_friends`, `miniapp_guild_events`, `miniapp_guild_visits` and `miniapp_style` in PostgreSQL using `src/lib/community.ts`. Provision these tables before use if the app database user lacks permission to create them. Daily visits earn 100 permanent guild XP per trainer per UTC day across all guilds. Check-in levels advance every 1,000 XP. The check-in button gains gold trim at level 2 and aurora trim at level 6. The guild's existing level remains separate.

The artwork cache holds up to 80 images from the project’s public species artwork host. Profile photos and API responses are excluded. Low power disables motion and reduces blur.

## Live checks before release

- Use two test accounts to request, accept and remove a friendship. Confirm both accounts see the change after refreshing.
- Check that only the leader can change roles and only the leader and co-leaders can post notices. Verify notices persist after reopening.
- Check Telegram photos, fullscreen, haptics and returning from the background on a phone. Test both themes with reduced motion enabled.
- Confirm the collection displays individual values for two copies of one species and counts that species once in the Pokédex.

- Test a second device for style synchronization, opt-in public card visibility, and turning visibility off.
- Check that a second guild visit in one UTC day is rejected, even after changing guilds.
- Try a touch scroll over collection cards and verify tilt clears on release or scroll.
