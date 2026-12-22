# PathFinder AI (Python + SQL + Streamlit)

This folder contains a standalone, light-mode **Python + SQL + Streamlit** implementation of PathFinder AI with login/signup credentials, predictive career readiness analytics, interactive roadmap tracking, and a persona-based AI career mentor.

## Setup & Run Locally

```bash
cd streamlit_app
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export GEMINI_API_KEY="your-gemini-api-key"
streamlit run app.py
```

## Database Configuration

- By default, data is saved to a local SQLite database (`streamlit_app/pathfinder.db`) with parameterized queries and salted `scrypt` password hashes.
- To connect to PostgreSQL / Cloud SQL instead, set these environment variables before launching:
  - `SQL_HOST`
  - `SQL_USER`
  - `SQL_PASSWORD`
  - `SQL_DB_NAME`
  - `SQL_PORT` (optional, defaults to `5432`)
