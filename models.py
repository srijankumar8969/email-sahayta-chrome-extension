from sqlalchemy import Column, String, Text, DateTime, func

from database import Base


class UserPrefs(Base):
    __tablename__ = "user_prefs"

    # Google account email acts as the user key — comes from the OAuth token,
    # never trust a client-supplied user id.
    email = Column(String, primary_key=True)
    tone = Column(String, default="professional")
    signature = Column(Text, default="")
    style_profile = Column(Text, nullable=True)  # summarized writing style, built from Sent folder
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())
