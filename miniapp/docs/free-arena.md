# Free trainer duel

The Home shortcut opens the same trainer arena as /pvp. In a private chat the command opens matchmaking. In groups the bot generates a new shared room link per command. Two trainers must tap the same invitation and choose Join group room. Anyone with the link may join. One trainer can have one active match at a time. Returning to the arena resumes that match.

Configure the Main Mini App for the primary Telegram bot to point to the deployed mini app root. The command uses the Telegram startapp parameter. Deploy both the Python bot and Next.js app. The app database user must be able to initialize miniapp_free_arena, or provision its table and indexes using the statements in src/app/api/free-pvp/route.ts.

The independent arena uses trainer names and three fixed moves. There are no entry costs, transfers, rewards, or changes to the collection or standings. Searches expire in 60 seconds. Both players choose secretly during each 20-second round. Server deadlines are evaluated on requests. The visible app polls every 1.4 seconds after a response, and checks again when it returns to the foreground. Matches older than 24 hours are cleaned up on a later join.

Verify on two Telegram accounts before release. Confirm that a private queue cannot pair with a group room, selections stay hidden, leaving awards the other player the match, and a timed-out player cannot submit late. Check the Home shortcut, command menu, return to Home, and closing and reopening the app mid-match.
