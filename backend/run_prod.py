"""Production entry point for ForeignTrade application.

Run this when serving the app in production mode (no auto-reload).
The frontend is served from static files built by `vite build`.
"""

import os
import sys

# Ensure working directory is the application directory when running as PyInstaller bundle
if getattr(sys, 'frozen', False):
    os.chdir(os.path.dirname(sys.executable))

from app.main import app  # noqa: E402
import uvicorn  # noqa: E402

if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run(app, host=host, port=port, log_level="info")
