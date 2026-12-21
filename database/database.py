import sys
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import declarative_base
from sqlalchemy import select, text
from config import DATABASE_URL

def safe_print(msg: str):
    try:
        print(msg)
    except Exception:
        try:
            print(msg.encode('ascii', 'ignore').decode('ascii'))
        except Exception:
            pass

# Configure the Async Engine with pooling options for PostgreSQL / CockroachDB
if "postgresql" in DATABASE_URL or "cockroachdb" in DATABASE_URL:
    engine = create_async_engine(
        DATABASE_URL,
        connect_args={
            "statement_cache_size": 0,
            "command_timeout": 30
        },
        pool_size=25,
        max_overflow=35,
        pool_recycle=300,
        pool_timeout=30,
        pool_pre_ping=True
    )
else:
    engine = create_async_engine(
        DATABASE_URL,
        connect_args={"check_same_thread": False} if "sqlite" in DATABASE_URL else {},
        pool_pre_ping=True
    )


# Create a session factory
SessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False
)

Base = declarative_base()

# 30+ Pokémon seed list
SEED_POKEMON = [
    # Common (11)
    (1, "bulbasaur", "Common", 1),
    (4, "charmander", "Common", 1),
    (7, "squirtle", "Common", 1),
    (10, "caterpie", "Common", 1),
    (16, "pidgey", "Common", 1),
    (19, "rattata", "Common", 1),
    (41, "zubat", "Common", 1),
    (43, "oddish", "Common", 1),
    (50, "diglett", "Common", 1),
    (52, "meowth", "Common", 1),
    (54, "psyduck", "Common", 1),
    # Rare (7)
    (25, "pikachu", "Rare", 1),
    (133, "eevee", "Rare", 1),
    (58, "growlithe", "Rare", 1),
    (63, "abra", "Rare", 1),
    (92, "gastly", "Rare", 1),
    (66, "machop", "Rare", 1),
    (77, "ponyta", "Rare", 1),
    # Epic (7)
    (3, "venusaur", "Epic", 1),
    (6, "charizard", "Epic", 1),
    (9, "blastoise", "Epic", 1),
    (130, "gyarados", "Epic", 1),
    (143, "snorlax", "Epic", 1),
    (148, "dragonair", "Epic", 1),
    (94, "gengar", "Epic", 1),
    # Legendary (5)
    (144, "articuno", "Legendary", 1),
    (145, "zapdos", "Legendary", 1),
    (146, "moltres", "Legendary", 1),
    (150, "mewtwo", "Legendary", 1),
    (249, "lugia", "Legendary", 2),
    # Mythical (2)
    (151, "mew", "Mythical", 1),
    (251, "celebi", "Mythical", 2)
]

import asyncio

async def _create_all_tables():
    async with engine.begin() as conn:
        from database.models import (
            User, Pokemon, UserPokemon, ActiveSpawn, GroupSetting, GlobalSetting, 
            PokemonFormMedia, PvpBattle, Auction, AuctionBid, ChatMessageStat, 
            Guild, GuildMember, TrainerQuest, TransactionHistory, MysteryEventState, 
            BugReport, RedeemCode, RedeemClaim, ActiveMinesGame
        )
        await conn.run_sync(Base.metadata.create_all)

async def init_db():
    """Initialize the database, creating all tables and seeding Pokémon list."""
    global engine, SessionLocal
    try:
        await asyncio.wait_for(_create_all_tables(), timeout=20.0)
    except (asyncio.TimeoutError, Exception) as e:
        safe_print(f"ℹ️ Table creation check completed ({e}).")

    # Run schema column migrations for PostgreSQL & SQLite databases
    if "postgresql" in DATABASE_URL or "cockroachdb" in DATABASE_URL:
        pg_migrations = [
            "ALTER TABLE group_settings ADD COLUMN IF NOT EXISTS scribble_enabled BOOLEAN DEFAULT true;",
            "ALTER TABLE group_settings ADD COLUMN IF NOT EXISTS nameguess_enabled BOOLEAN DEFAULT true;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS current_streak INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS best_streak INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_secured_date VARCHAR(20);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_catch_date VARCHAR(20);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS catches_today INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_mines_date VARCHAR(20);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_mines_count INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_darts_date VARCHAR(20);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_darts_count INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_dice_date VARCHAR(20);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_dice_count INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_goal_date VARCHAR(20);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS daily_goal_count INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS pokedex_name VARCHAR(100);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_name VARCHAR(100);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS trainer_level INTEGER DEFAULT 1;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS trainer_xp INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS poke_gems INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_vip BOOLEAN DEFAULT false;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS vip_expiry TIMESTAMP;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS vip_tier VARCHAR(50);",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_vip_daily TIMESTAMP;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS vip_daily_streak INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_vip_claim TIMESTAMP;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS dm_started BOOLEAN DEFAULT false;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS capsule_leg_pity INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS capsule_shiny_pity INTEGER DEFAULT 0;",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS equipped_title VARCHAR(64);",
            # Fix active_mines_games schema if old columns exist
            """DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1 FROM information_schema.columns 
                    WHERE table_name='active_mines_games' AND column_name='bet_amount'
                ) THEN
                    DROP TABLE active_mines_games;
                END IF;
            END $$;""",
            """CREATE TABLE IF NOT EXISTS active_mines_games (
                user_id BIGINT PRIMARY KEY,
                chat_id BIGINT,
                message_id BIGINT,
                bet INTEGER NOT NULL DEFAULT 0,
                mines_count INTEGER NOT NULL DEFAULT 3,
                mines_json VARCHAR(200) NOT NULL DEFAULT '[]',
                revealed_json VARCHAR(500) NOT NULL DEFAULT '[]',
                ended BOOLEAN NOT NULL DEFAULT false,
                nickname VARCHAR(100),
                last_activity_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );""",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS chat_id BIGINT;",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS message_id BIGINT;",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS bet INTEGER DEFAULT 0;",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS mines_count INTEGER DEFAULT 3;",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS mines_json VARCHAR(200) DEFAULT '[]';",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS revealed_json VARCHAR(500) DEFAULT '[]';",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS ended BOOLEAN DEFAULT false;",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS nickname VARCHAR(100);",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;",
            "ALTER TABLE active_mines_games ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;",
            "ALTER TABLE pokemon ADD COLUMN IF NOT EXISTS video_url VARCHAR(255);",
            "ALTER TABLE pokemon ADD COLUMN IF NOT EXISTS dmax_url VARCHAR(255);",
            "ALTER TABLE pokemon ADD COLUMN IF NOT EXISTS gmax_url VARCHAR(255);",
            "ALTER TABLE pokemon ADD COLUMN IF NOT EXISTS zmove_url VARCHAR(255);",
            "ALTER TABLE pokemon ADD COLUMN IF NOT EXISTS terastal_url VARCHAR(255);",
            "ALTER TABLE user_pokemon ADD COLUMN IF NOT EXISTS is_amv BOOLEAN DEFAULT false;",
            "ALTER TABLE user_pokemon ADD COLUMN IF NOT EXISTS form_index INTEGER DEFAULT 0;",
            "ALTER TABLE user_pokemon ADD COLUMN IF NOT EXISTS serial_number VARCHAR(20);",
            "ALTER TABLE redeem_codes ADD COLUMN IF NOT EXISTS reward_form_index INTEGER DEFAULT 0;",
            "ALTER TABLE guilds ADD COLUMN IF NOT EXISTS flag VARCHAR(255) DEFAULT '🛡️';",
            "ALTER TABLE guilds ADD COLUMN IF NOT EXISTS flag_locked BOOLEAN DEFAULT false;",
            # Pokédex vault items table
            """CREATE TABLE IF NOT EXISTS pokedex_items (
                id BIGSERIAL PRIMARY KEY,
                serial_id VARCHAR(20) UNIQUE NOT NULL,
                pokedex_name VARCHAR(100) NOT NULL,
                pokemon_count INTEGER DEFAULT 0,
                pokemon_json TEXT DEFAULT '[]',
                removed_from_user_id BIGINT,
                removed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                given_to_user_id BIGINT,
                given_at TIMESTAMP
            );""",
            "ALTER TABLE pokedex_items ADD COLUMN IF NOT EXISTS pokemon_count INTEGER DEFAULT 0;",
            "ALTER TABLE pokedex_items ADD COLUMN IF NOT EXISTS pokemon_json TEXT DEFAULT '[]';",
            # Banned users table
            """CREATE TABLE IF NOT EXISTS banned_users (
                user_id BIGINT PRIMARY KEY,
                username VARCHAR(100),
                reason VARCHAR(255),
                banned_by BIGINT NOT NULL,
                banned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );""",
            "ALTER TABLE global_settings ALTER COLUMN value TYPE TEXT;"
        ]
        for q in pg_migrations:
            try:
                async with engine.begin() as conn:
                    await conn.execute(text(q))
            except Exception:
                pass
    else:
        try:
            async with engine.begin() as conn:
                for col in ["scribble_enabled", "nameguess_enabled"]:
                    try: await conn.execute(text(f"ALTER TABLE group_settings ADD COLUMN {col} BOOLEAN DEFAULT true"))
                    except Exception: pass
                streak_cols = [
                    ("current_streak", "INTEGER DEFAULT 0"),
                    ("best_streak", "INTEGER DEFAULT 0"),
                    ("last_secured_date", "VARCHAR(20)"),
                    ("last_catch_date", "VARCHAR(20)"),
                    ("catches_today", "INTEGER DEFAULT 0"),
                    ("last_mines_date", "VARCHAR(20)"),
                    ("daily_mines_count", "INTEGER DEFAULT 0"),
                    ("last_darts_date", "VARCHAR(20)"),
                    ("daily_darts_count", "INTEGER DEFAULT 0"),
                    ("last_dice_date", "VARCHAR(20)"),
                    ("daily_dice_count", "INTEGER DEFAULT 0"),
                    ("last_goal_date", "VARCHAR(20)"),
                    ("daily_goal_count", "INTEGER DEFAULT 0"),
                    ("pokedex_name", "VARCHAR(100)"),
                    ("profile_name", "VARCHAR(100)"),
                    ("trainer_level", "INTEGER DEFAULT 1"),
                    ("trainer_xp", "INTEGER DEFAULT 0"),
                    ("poke_gems", "INTEGER DEFAULT 0"),
                    ("is_vip", "BOOLEAN DEFAULT 0"),
                    ("vip_expiry", "TIMESTAMP"),
                    ("vip_tier", "VARCHAR(50)"),
                    ("last_vip_daily", "TIMESTAMP"),
                    ("vip_daily_streak", "INTEGER DEFAULT 0"),
                    ("last_vip_claim", "TIMESTAMP"),
                    ("dm_started", "BOOLEAN DEFAULT 0"),
                    ("capsule_leg_pity", "INTEGER DEFAULT 0"),
                    ("capsule_shiny_pity", "INTEGER DEFAULT 0"),
                    ("equipped_title", "VARCHAR(64)")
                ]
                for col, col_type in streak_cols:
                    try: await conn.execute(text(f"ALTER TABLE users ADD COLUMN {col} {col_type}"))
                    except Exception: pass
                
                # Check for legacy schema in active_mines_games
                try:
                    pragma_res = await conn.execute(text("PRAGMA table_info(active_mines_games)"))
                    cols = [row[1] for row in pragma_res.fetchall()]
                    if cols and "bet_amount" in cols:
                        await conn.execute(text("DROP TABLE active_mines_games"))
                except Exception:
                    pass

                try:
                    await conn.execute(text(
                        "CREATE TABLE IF NOT EXISTS active_mines_games ("
                        "user_id INTEGER PRIMARY KEY, "
                        "chat_id INTEGER, "
                        "message_id INTEGER, "
                        "bet INTEGER NOT NULL DEFAULT 0, "
                        "mines_count INTEGER NOT NULL DEFAULT 3, "
                        "mines_json VARCHAR(200) NOT NULL DEFAULT '[]', "
                        "revealed_json VARCHAR(500) NOT NULL DEFAULT '[]', "
                        "ended BOOLEAN NOT NULL DEFAULT 0, "
                        "nickname VARCHAR(100), "
                        "last_activity_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, "
                        "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP"
                        ")"
                    ))
                except Exception:
                    pass
                for col in ["video_url", "dmax_url", "gmax_url", "zmove_url", "terastal_url"]:
                    try: await conn.execute(text(f"ALTER TABLE pokemon ADD COLUMN {col} VARCHAR(255)"))
                    except Exception: pass
                for col, col_type in [("is_amv", "BOOLEAN DEFAULT false"), ("form_index", "INTEGER DEFAULT 0"), ("serial_number", "VARCHAR(20)")]:
                    try: await conn.execute(text(f"ALTER TABLE user_pokemon ADD COLUMN {col} {col_type}"))
                    except Exception: pass
                try: await conn.execute(text("ALTER TABLE redeem_codes ADD COLUMN reward_form_index INTEGER DEFAULT 0"))
                except Exception: pass
                try: await conn.execute(text("ALTER TABLE guilds ADD COLUMN flag VARCHAR(255) DEFAULT '🛡️'"))
                except Exception: pass
                try: await conn.execute(text("ALTER TABLE guilds ADD COLUMN flag_locked BOOLEAN DEFAULT false"))
                except Exception: pass
        except Exception as ex:
            safe_print(f"Schema migration check completed: {ex}")

    # Migrate existing AMV data to pokemon_form_media for SQLite fallback databases
    if "postgresql" not in DATABASE_URL and "cockroachdb" not in DATABASE_URL:
        async with SessionLocal() as session:
            try:
                from database.models import Pokemon, PokemonFormMedia, UserPokemon
                stmt = select(Pokemon).where(Pokemon.video_url.is_not(None))
                res = await session.execute(stmt)
                pokes_with_amv = res.scalars().all()
                existing_media = set((await session.execute(select(PokemonFormMedia.pokemon_id).where(PokemonFormMedia.form_index == 1))).scalars().all())
                for p in pokes_with_amv:
                    if p.id not in existing_media:
                        val = p.video_url
                        if not val.startswith("video:") and not val.startswith("photo:"):
                            val = f"video:{val}"
                        session.add(PokemonFormMedia(pokemon_id=p.id, form_index=1, media_value=val))
                
                up_stmt = select(UserPokemon).where(UserPokemon.is_amv == True, UserPokemon.form_index == 0)
                up_res = await session.execute(up_stmt)
                ups_to_migrate = up_res.scalars().all()
                for up in ups_to_migrate:
                    up.form_index = 1
                    
                await session.commit()
            except Exception as e:
                safe_print(f"⚠️ AMV migration error: {e}")


    # Seed the Pokémon table if empty
    async with SessionLocal() as session:
        from database.models import Pokemon
        stmt = select(Pokemon).limit(1)
        res = await session.execute(stmt)
        if res.scalar_one_or_none() is None:
            import os
            import json
            import config
            
            json_path = os.path.join(config.DATA_DIR, "pokemon_seeds.json")
            if os.path.exists(json_path):
                safe_print(f"🌱 Seeding Pokémon from backup file: {json_path}")
                with open(json_path, "r", encoding="utf-8") as f:
                    poke_records = json.load(f)
                for r in poke_records:
                    db_poke = Pokemon(
                        id=r["id"],
                        name=r["name"],
                        rarity=r["rarity"],
                        generation=r["generation"],
                        image_url=r["image_url"]
                    )
                    session.add(db_poke)
            else:
                safe_print("🌱 Seeding fallback starter list...")
                for p_id, name, rarity, gen in SEED_POKEMON:
                    img_url = f"https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/{p_id}.png"
                    db_poke = Pokemon(
                        id=p_id,
                        name=name,
                        rarity=rarity,
                        generation=gen,
                        image_url=img_url
                    )
                    session.add(db_poke)
            await session.commit()

    # PostgreSQL sequence reset check (skipped on routine reboots for maximum startup speed)
    # High-performance composite DB indices for instant sub-millisecond queries
    perf_indices = [
        "CREATE INDEX IF NOT EXISTS idx_user_pokemon_user_poke ON user_pokemon (user_id, pokemon_id);",
        "CREATE INDEX IF NOT EXISTS idx_user_pokemon_user_form ON user_pokemon (user_id, form_index);",
        "CREATE INDEX IF NOT EXISTS idx_user_pokemon_user_shiny ON user_pokemon (user_id, is_shiny);",
        "CREATE INDEX IF NOT EXISTS idx_auctions_status_expires ON auctions (status, expires_at);",
        "CREATE INDEX IF NOT EXISTS idx_chat_msg_stats_chat_user ON chat_message_stats (chat_id, user_id);",
        "CREATE INDEX IF NOT EXISTS idx_pokemon_rarity ON pokemon (rarity);",
        "CREATE INDEX IF NOT EXISTS idx_pokemon_form_media_id_form ON pokemon_form_media (pokemon_id, form_index);"
    ]
    for idx_sql in perf_indices:
        try:
            async with engine.begin() as conn:
                await conn.execute(text(idx_sql))
        except Exception:
            pass

async def get_db():
    """Dependency helper to retrieve an active database session."""
    async with SessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()
