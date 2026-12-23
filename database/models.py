from sqlalchemy import Column, Integer, BigInteger, String, Boolean, DateTime, ForeignKey, func, Text, LargeBinary
from sqlalchemy.orm import relationship
from database.database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(BigInteger, primary_key=True)  # Telegram User ID
    username = Column(String(100), nullable=True)
    nickname = Column(String(100), nullable=True)
    coins = Column(Integer, default=500, nullable=False)
    last_daily_at = Column(DateTime, nullable=True)
    last_spin_at = Column(DateTime, nullable=True)
    has_shiny_charm = Column(Boolean, default=False, nullable=False)
    current_streak = Column(Integer, default=0, nullable=False)
    best_streak = Column(Integer, default=0, nullable=False)
    last_secured_date = Column(String(20), nullable=True)
    last_catch_date = Column(String(20), nullable=True)
    catches_today = Column(Integer, default=0, nullable=False)
    last_mines_date = Column(String(20), nullable=True)
    daily_mines_count = Column(Integer, default=0, nullable=False)
    last_darts_date = Column(String(20), nullable=True)
    daily_darts_count = Column(Integer, default=0, nullable=False)
    last_dice_date = Column(String(20), nullable=True)
    daily_dice_count = Column(Integer, default=0, nullable=False)
    last_goal_date = Column(String(20), nullable=True)
    daily_goal_count = Column(Integer, default=0, nullable=False)
    pokedex_name = Column(String(100), nullable=True)
    profile_name = Column(String(100), nullable=True)
    trainer_level = Column(Integer, default=1, nullable=False)
    trainer_xp = Column(Integer, default=0, nullable=False)
    poke_gems = Column(Integer, default=0, nullable=False)
    is_vip = Column(Boolean, default=False, nullable=False)
    vip_expiry = Column(DateTime, nullable=True)
    vip_tier = Column(String(50), nullable=True)
    last_vip_daily = Column(DateTime, nullable=True)
    vip_daily_streak = Column(Integer, default=0, nullable=False)
    last_vip_claim = Column(DateTime, nullable=True)
    dm_started = Column(Boolean, default=False, nullable=False)
    capsule_leg_pity = Column(Integer, default=0, nullable=False)
    capsule_shiny_pity = Column(Integer, default=0, nullable=False)
    equipped_title = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=func.now(), nullable=False)

    # Relationships
    pokemon_collection = relationship("UserPokemon", back_populates="user", cascade="all, delete-orphan")

class Pokemon(Base):
    __tablename__ = "pokemon"

    id = Column(Integer, primary_key=True)  # PokeAPI ID (e.g. 1 for Bulbasaur)
    name = Column(String(100), unique=True, nullable=False)  # Lowercase name
    rarity = Column(String(50), nullable=False)  # Common, Rare, Epic, Legendary, Mythical
    generation = Column(Integer, default=1, nullable=False)
    image_url = Column(String(255), nullable=False)
    video_url = Column(String(255), nullable=True)
    dmax_url = Column(String(255), nullable=True)
    gmax_url = Column(String(255), nullable=True)
    zmove_url = Column(String(255), nullable=True)
    terastal_url = Column(String(255), nullable=True)

    # Relationships
    user_captures = relationship("UserPokemon", back_populates="pokemon")
    active_spawns = relationship("ActiveSpawn", back_populates="pokemon")

class UserPokemon(Base):
    __tablename__ = "user_pokemon"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    pokemon_id = Column(Integer, ForeignKey("pokemon.id", ondelete="CASCADE"), nullable=False, index=True)
    nickname = Column(String(100), nullable=True)
    is_shiny = Column(Boolean, default=False, nullable=False)
    is_amv = Column(Boolean, default=False, nullable=False)
    form_index = Column(Integer, default=0, nullable=False)
    serial_number = Column(String(20), nullable=True)
    level = Column(Integer, default=1, nullable=False)
    xp = Column(Integer, default=0, nullable=False)
    iv_hp = Column(Integer, default=0, nullable=False)
    iv_atk = Column(Integer, default=0, nullable=False)
    iv_def = Column(Integer, default=0, nullable=False)
    iv_spd = Column(Integer, default=0, nullable=False)
    caught_at = Column(DateTime, default=func.now(), nullable=False)

    # Relationships
    user = relationship("User", back_populates="pokemon_collection")
    pokemon = relationship("Pokemon", back_populates="user_captures")

class ActiveSpawn(Base):
    __tablename__ = "active_spawn"

    chat_id = Column(BigInteger, primary_key=True)  # Group Chat ID
    pokemon_id = Column(Integer, ForeignKey("pokemon.id", ondelete="CASCADE"), nullable=False)
    is_shiny = Column(Boolean, default=False, nullable=False)
    message_id = Column(BigInteger, nullable=True)  # ID of spawn message
    spawned_at = Column(DateTime, default=func.now(), nullable=False)

    # Relationships
    pokemon = relationship("Pokemon", back_populates="active_spawns")

class GroupSetting(Base):
    __tablename__ = "group_settings"

    chat_id = Column(BigInteger, primary_key=True)  # Group Chat ID
    message_counter = Column(Integer, default=0, nullable=False)
    spawn_threshold = Column(Integer, default=100, nullable=False)  # Threshold (30-300)
    enabled = Column(Boolean, default=True, nullable=False)
    scribble_enabled = Column(Boolean, default=True, nullable=False)
    nameguess_enabled = Column(Boolean, default=True, nullable=False)

class GlobalSetting(Base):
    __tablename__ = "global_settings"

    key = Column(String(100), primary_key=True)
    value = Column(Text, nullable=False)


class RedeemCode(Base):
    __tablename__ = "redeem_codes"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    code = Column(String(50), unique=True, nullable=False)
    reward_type = Column(String(20), nullable=False)  # "coins" or "pokemon"
    reward_value = Column(Integer, nullable=True)     # coin amount or pokemon_id
    reward_is_shiny = Column(Boolean, default=False, nullable=False)
    reward_is_amv = Column(Boolean, default=False, nullable=False)
    reward_form_index = Column(Integer, default=0, nullable=False)
    usage_limit = Column(Integer, default=1, nullable=False)
    usage_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime, default=func.now(), nullable=False)


class RedeemClaim(Base):
    __tablename__ = "redeem_claims"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    code_id = Column(BigInteger, ForeignKey("redeem_codes.id", ondelete="CASCADE"), nullable=False)
    claimed_at = Column(DateTime, default=func.now(), nullable=False)


class PokemonFormMedia(Base):
    __tablename__ = "pokemon_form_media"

    pokemon_id = Column(Integer, ForeignKey("pokemon.id", ondelete="CASCADE"), primary_key=True)
    form_index = Column(Integer, primary_key=True)
    media_value = Column(String(255), nullable=False)


class PokemonArtPreview(Base):
    __tablename__ = "pokemon_art_previews"

    pokemon_id = Column(Integer, ForeignKey("pokemon.id", ondelete="CASCADE"), primary_key=True)
    form_index = Column(Integer, primary_key=True)
    media_value = Column(String(255), nullable=False)
    image = Column(LargeBinary, nullable=False)
    is_poster = Column(Boolean, nullable=False)


class PvpBattle(Base):
    __tablename__ = "pvp_battles"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    chat_id = Column(BigInteger, nullable=False)
    message_id = Column(BigInteger, nullable=False)
    challenger_id = Column(BigInteger, nullable=False)
    opponent_id = Column(BigInteger, nullable=False)
    bet = Column(Integer, default=0, nullable=False)
    format_type = Column(Integer, default=3, nullable=False)  # 3 or 6 Pokemon
    status = Column(String(50), default="WAITING", nullable=False)
    draft_json = Column(String(4000), nullable=True)
    created_at = Column(DateTime, default=func.now(), nullable=False)


class Auction(Base):
    __tablename__ = "auctions"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    seller_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    pokemon_id = Column(Integer, ForeignKey("pokemon.id", ondelete="CASCADE"), nullable=False, index=True)
    nickname = Column(String(100), nullable=True)
    is_shiny = Column(Boolean, default=False, nullable=False)
    is_amv = Column(Boolean, default=False, nullable=False)
    form_index = Column(Integer, default=0, nullable=False)
    serial_number = Column(String(20), nullable=True)
    level = Column(Integer, default=1, nullable=False)
    xp = Column(Integer, default=0, nullable=False)
    iv_hp = Column(Integer, default=0, nullable=False)
    iv_atk = Column(Integer, default=0, nullable=False)
    iv_def = Column(Integer, default=0, nullable=False)
    iv_spd = Column(Integer, default=0, nullable=False)

    starting_price = Column(Integer, nullable=False)
    current_bid = Column(Integer, default=0, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    created_at = Column(DateTime, default=func.now(), nullable=False)
    status = Column(String(20), default="ACTIVE", nullable=False, index=True)  # "ACTIVE", "COMPLETED", "CANCELLED"
    channel_message_id = Column(BigInteger, nullable=True)
    channel_chat_id = Column(BigInteger, nullable=True)

    # Relationships
    pokemon = relationship("Pokemon")
    seller = relationship("User", foreign_keys=[seller_id])


class AuctionBid(Base):
    __tablename__ = "auction_bids"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    auction_id = Column(BigInteger, ForeignKey("auctions.id", ondelete="CASCADE"), nullable=False, index=True)
    bidder_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    amount = Column(Integer, nullable=False)
    bid_at = Column(DateTime, default=func.now(), nullable=False)

    # Relationships
    bidder = relationship("User", foreign_keys=[bidder_id])


class ChatMessageStat(Base):
    __tablename__ = "chat_message_stats"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    chat_id = Column(BigInteger, nullable=False, index=True)
    daily_count = Column(Integer, default=0, nullable=False)
    weekly_count = Column(Integer, default=0, nullable=False)
    monthly_count = Column(Integer, default=0, nullable=False)
    overall_count = Column(Integer, default=0, nullable=False)
    last_daily_reset = Column(String(20), nullable=True)   # "YYYY-MM-DD"
    last_weekly_reset = Column(String(20), nullable=True)  # "YYYY-WW"
    last_monthly_reset = Column(String(20), nullable=True) # "YYYY-MM"

    # Relationships
    user = relationship("User", foreign_keys=[user_id])


class Guild(Base):
    __tablename__ = "guilds"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    name = Column(String(100), unique=True, nullable=False)
    tag = Column(String(10), unique=True, nullable=False)
    owner_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    treasury = Column(Integer, default=0, nullable=False)
    level = Column(Integer, default=1, nullable=False)
    flag = Column(String(255), default="🛡️", nullable=False)
    flag_locked = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=func.now(), nullable=False)

    owner = relationship("User", foreign_keys=[owner_id])


class GuildMember(Base):
    __tablename__ = "guild_members"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    guild_id = Column(BigInteger, ForeignKey("guilds.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True)
    role = Column(String(20), default="member", nullable=False)  # "leader", "co_leader", "member"
    joined_at = Column(DateTime, default=func.now(), nullable=False)

    guild = relationship("Guild")
    user = relationship("User", foreign_keys=[user_id])


class TrainerQuest(Base):
    __tablename__ = "trainer_quests"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    quest_key = Column(String(50), nullable=False)
    progress = Column(Integer, default=0, nullable=False)
    target = Column(Integer, nullable=False)
    is_claimed = Column(Boolean, default=False, nullable=False)
    period = Column(String(20), default="daily", nullable=False)  # "daily", "weekly"
    created_at = Column(DateTime, default=func.now(), nullable=False)


class TransactionHistory(Base):
    __tablename__ = "transaction_history"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    amount = Column(BigInteger, nullable=False)  # positive for gain, negative for spent
    category = Column(String(50), nullable=False)
    description = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=func.now(), nullable=False)

class MysteryEventState(Base):
    __tablename__ = "mystery_event_state"

    key = Column(String(50), primary_key=True)
    value = Column(String(500), nullable=False)
    updated_at = Column(DateTime, default=func.now(), onupdate=func.now(), nullable=False)


class BugReport(Base):
    __tablename__ = "bug_reports"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(BigInteger, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    chat_id = Column(BigInteger, nullable=False)
    content = Column(String(1000), nullable=False)
    status = Column(String(20), default="PENDING", nullable=False)
    created_at = Column(DateTime, default=func.now(), nullable=False)

    user = relationship("User", foreign_keys=[user_id])


class ActiveMinesGame(Base):
    __tablename__ = "active_mines_games"

    user_id = Column(BigInteger, primary_key=True)
    chat_id = Column(BigInteger, nullable=True)
    message_id = Column(BigInteger, nullable=True)
    bet = Column(Integer, nullable=False)
    mines_count = Column(Integer, nullable=False)
    mines_json = Column(String(200), nullable=False)
    revealed_json = Column(String(500), default="[]", nullable=False)
    ended = Column(Boolean, default=False, nullable=False)
    nickname = Column(String(100), nullable=True)
    last_activity_at = Column(DateTime, default=func.now(), nullable=False)
    created_at = Column(DateTime, default=func.now(), nullable=False)


class PokedexItem(Base):
    """Stores Pokédex NFT-style items that have been detached from a user.
    Each item has a unique serial_id and stores all the Pokémon that were in the Pokédex.
    An owner can give a stored item to any user, transferring and merging all Pokémon."""
    __tablename__ = "pokedex_items"

    id = Column(BigInteger, primary_key=True, autoincrement=True)
    serial_id = Column(String(20), unique=True, nullable=False)   # e.g. PDX-0001
    pokedex_name = Column(String(100), nullable=False)             # display name stored inside
    pokemon_count = Column(Integer, default=0, nullable=False)     # count of pokemon contained
    pokemon_json = Column(String(200000), default="[]", nullable=True) # serialized Pokemon data
    removed_from_user_id = Column(BigInteger, nullable=True)       # original owner when removed
    removed_at = Column(DateTime, default=func.now(), nullable=False)
    given_to_user_id = Column(BigInteger, nullable=True)           # set when transferred out
    given_at = Column(DateTime, nullable=True)


class BannedUser(Base):
    """Tracks users permanently banned from using the bot by the owner."""
    __tablename__ = "banned_users"

    user_id = Column(BigInteger, primary_key=True)
    username = Column(String(100), nullable=True)
    reason = Column(String(255), nullable=True)
    banned_by = Column(BigInteger, nullable=False)   # owner ID who banned
    banned_at = Column(DateTime, default=func.now(), nullable=False)





