"""PathFinder AI — Standalone Light-Mode Streamlit Dashboard.

Run locally with:
    pip install -r streamlit_app/requirements.txt
    export GEMINI_API_KEY="your-api-key"
    streamlit run streamlit_app/app.py
"""

from __future__ import annotations

import pandas as pd
import plotly.graph_objects as go
import streamlit as st
from dotenv import load_dotenv

import ai_service
import analytics
import db

load_dotenv()
db.init_db()

st.set_page_config(
    page_title="PathFinder AI — Career Dashboard",
    page_icon="🧭",
    layout="wide",
    initial_sidebar_state="expanded",
)

ROLE_OPTIONS = [
    "AI / ML Engineer",
    "Data Scientist",
    "Software Engineer",
    "Full-Stack Developer",
    "Cloud / DevOps Engineer",
    "Cybersecurity Analyst",
    "Product Manager",
]

STRUGGLE_OPTIONS = [
    "Tutorial hell",
    "No clear direction",
    "Lack of portfolio projects",
    "Struggling with interviews",
    "Inconsistent study habits",
]

PERSONA_LABELS = {
    "senior": "Friendly Senior Mentor",
    "strict": "Strict Teacher Mode",
    "future": "Future You (5 Years Ahead)",
}


def init_session_state() -> None:
    if "user" not in st.session_state:
        st.session_state.user = None
    if "workspace" not in st.session_state:
        st.session_state.workspace = {
            "profile": None,
            "analysis": None,
            "completed_ids": [],
            "messages": [],
        }
    if "nav" not in st.session_state:
        st.session_state.nav = "Diagnostic Intake"
    if "persona" not in st.session_state:
        st.session_state.persona = "senior"


def load_user_workspace(user_id: int) -> None:
    ws = db.get_workspace(user_id)
    st.session_state.workspace = ws
    if ws.get("analysis"):
        st.session_state.nav = "Diagnosis & Readiness"
    else:
        st.session_state.nav = "Diagnostic Intake"


def render_auth_screen() -> None:
    left, right = st.columns([1.05, 1], gap="large")
    with left:
        st.title("PathFinder AI")
        st.subheader("Your light-mode career diagnostics & roadmap dashboard")
        st.write(
            "Sign in to save your diagnostic profile, predictive career readiness "
            "metrics, interactive learning checklist, and AI mentor conversations in SQL."
        )
        st.divider()
        c1, c2 = st.columns(2)
        c1.metric("Readiness Engine", "50 / 30 / 20", "Weighted score")
        c2.metric("Persistence", "SQL", "SQLite / PostgreSQL")
        st.caption(
            "Passwords are salted and hashed with scrypt on the server. All database "
            "queries use parameterized statements."
        )

    with right:
        with st.container(border=True):
            tab_login, tab_signup = st.tabs(["Log In", "Sign Up"])

            with tab_login:
                with st.form("login_form"):
                    email = st.text_input("Email address", key="login_email")
                    password = st.text_input(
                        "Password", type="password", key="login_password"
                    )
                    submitted = st.form_submit_button(
                        "Log In", type="primary", use_container_width=True
                    )
                if submitted:
                    user, err = db.login_user(email, password)
                    if err or not user:
                        st.error(err or "Could not sign in.")
                    else:
                        st.session_state.user = user
                        load_user_workspace(user["id"])
                        st.rerun()

            with tab_signup:
                with st.form("signup_form"):
                    full_name = st.text_input("Full name", key="signup_name")
                    email = st.text_input("Email address", key="signup_email")
                    password = st.text_input(
                        "Password (min 8 chars)",
                        type="password",
                        key="signup_password",
                    )
                    confirm = st.text_input(
                        "Confirm password", type="password", key="signup_confirm"
                    )
                    submitted = st.form_submit_button(
                        "Create Account", type="primary", use_container_width=True
                    )
                if submitted:
                    if password != confirm:
                        st.error("Passwords do not match.")
                    else:
                        user, err = db.signup_user(full_name, email, password)
                        if err or not user:
                            st.error(err or "Could not create account.")
                        else:
                            st.session_state.user = user
                            load_user_workspace(user["id"])
                            st.rerun()


def render_gauge(score: int) -> go.Figure:
    fig = go.Figure(
        go.Indicator(
            mode="gauge+number",
            value=score,
            number={"suffix": "%", "font": {"size": 34, "color": "#0F172A"}},
            gauge={
                "axis": {"range": [0, 100], "tickcolor": "#94A3B8"},
                "bar": {"color": "#2563EB"},
                "bgcolor": "#E2E8F0",
                "borderwidth": 0,
                "steps": [
                    {"range": [0, 50], "color": "#FEE2E2"},
                    {"range": [50, 75], "color": "#FEF3C7"},
                    {"range": [75, 100], "color": "#DCFCE7"},
                ],
                "threshold": {
                    "line": {"color": "#059669", "width": 3},
                    "thickness": 0.75,
                    "value": 85,
                },
            },
        )
    )
    fig.update_layout(
        height=210,
        margin=dict(l=16, r=16, t=16, b=8),
        paper_bgcolor="rgba(0,0,0,0)",
        font={"family": "sans-serif"},
    )
    return fig


def render_intake(user_id: int) -> None:
    st.header("Diagnostic Intake")
    st.write(
        "Upload a resume or notes file, or describe what you have studied and built. "
        "Select one or more target roles to generate your custom plan."
    )

    existing_profile = st.session_state.workspace.get("profile") or {}
    uploaded_resume = existing_profile.get("uploaded_resume")

    with st.container(border=True):
        st.subheader("Step 1 · Optional Resume or Notes Upload")
        uploaded_file = st.file_uploader(
            "Upload PDF, TXT, PNG, or JPG",
            type=["pdf", "txt", "png", "jpg", "jpeg"],
        )
        if uploaded_file is not None and st.button("Extract Background with AI"):
            with st.spinner("Extracting skills and projects..."):
                try:
                    extracted = ai_service.extract_resume_bytes(
                        uploaded_file.getvalue(),
                        uploaded_file.type or "application/octet-stream",
                        uploaded_file.name,
                    )
                    uploaded_resume = extracted
                    st.success(
                        f"Extracted {len(extracted.get('skills', []))} skills from {uploaded_file.name}."
                    )
                    st.session_state.draft_resume = extracted
                except Exception as exc:
                    st.error(f"Could not extract resume: {exc}")

    if "draft_resume" in st.session_state:
        uploaded_resume = st.session_state.draft_resume

    with st.form("intake_form"):
        st.subheader("Step 2 · Quick Career Profile")
        status = st.selectbox(
            "Current status",
            ["Undergraduate Student", "Recent Graduate", "Self-Taught Learner", "Career Switcher"],
            index=0,
        )
        default_summary = existing_profile.get("recent_work_summary") or (
            uploaded_resume.get("summary", "") if uploaded_resume else ""
        )
        recent_work_summary = st.text_area(
            "What have you studied or built over the past few months?",
            value=default_summary,
            height=130,
            placeholder="Example: Took a Python course, built a small Flask to-do app, started SQL basics...",
        )
        target_roles = st.multiselect(
            "Target career roles (pick one or more)",
            options=ROLE_OPTIONS,
            default=existing_profile.get("target_roles") or ["Software Engineer"],
        )
        primary_struggle = st.selectbox(
            "Biggest struggle right now",
            STRUGGLE_OPTIONS,
            index=0,
        )
        weekly_hours = st.slider(
            "Hours you can realistically study per week",
            min_value=2,
            max_value=40,
            value=int(existing_profile.get("weekly_hours") or 10),
        )
        submit = st.form_submit_button(
            "Generate Diagnosis & Roadmap", type="primary", use_container_width=True
        )

    if submit:
        if not target_roles:
            st.error("Please select at least one target role.")
            return
        if not recent_work_summary.strip() and not uploaded_resume:
            st.error("Please tell us a bit about your background or upload a resume.")
            return

        profile = {
            "status": status,
            "recent_work_summary": recent_work_summary.strip(),
            "primary_struggle": primary_struggle,
            "target_roles": target_roles,
            "weekly_hours": weekly_hours,
            "uploaded_resume": uploaded_resume,
        }
        with st.spinner("Generating your personalized diagnosis and roadmap..."):
            try:
                analysis = ai_service.generate_career_analysis(profile)
                db.save_profile(user_id, profile)
                db.save_analysis(user_id, analysis, [])
                st.session_state.workspace["profile"] = profile
                st.session_state.workspace["analysis"] = analysis
                st.session_state.workspace["completed_ids"] = []
                st.session_state.pop("draft_resume", None)
                st.session_state.nav = "Diagnosis & Readiness"
                st.rerun()
            except Exception as exc:
                st.error(f"Could not generate diagnosis: {exc}")


def render_diagnosis() -> None:
    profile = st.session_state.workspace.get("profile")
    analysis = st.session_state.workspace.get("analysis")
    if not profile or not analysis:
        st.info("Complete the Diagnostic Intake first to unlock your readiness analytics.")
        return

    metrics = analytics.compute_readiness_metrics(profile, analysis)

    st.header("Diagnosis & Predictive Career Readiness")
    st.write(
        "Client-side weighted analytics calculated from your skill overlap, "
        "project momentum, and weekly commitment."
    )

    with st.container(border=True):
        c1, c2 = st.columns([1, 1.4], gap="large")
        with c1:
            st.plotly_chart(
                render_gauge(metrics["readiness_score"]),
                use_container_width=True,
                config={"displayModeBar": False},
            )
            st.caption("Target industry readiness benchmark: 85%")
        with c2:
            st.subheader("What-If Weekly Hours Simulator")
            sim_hours = st.slider(
                "Simulate Weekly Hours",
                min_value=2,
                max_value=40,
                value=int(metrics["weekly_hours"]),
                key="sim_hours_slider",
            )
            sim_weeks = analytics.predict_weeks_to_target(
                metrics["readiness_score"], metrics["missing_count"], sim_hours
            )
            weeks_saved = metrics["predicted_weeks"] - sim_weeks

            m1, m2, m3 = st.columns(3)
            m1.metric("Current Plan", f"{metrics['predicted_weeks']} wks", f"{metrics['weekly_hours']} hrs/wk")
            m2.metric("Simulated Pace", f"{sim_weeks} wks", f"{sim_hours} hrs/wk")
            m3.metric("Time Difference", f"{abs(weeks_saved)} wks", "Saved" if weeks_saved > 0 else ("Added" if weeks_saved < 0 else "Same"))

            st.progress(metrics["skill_overlap_score"] / 100, text=f"Skill Overlap (50% weight): {metrics['skill_overlap_score']}%")
            st.progress(metrics["project_momentum_score"] / 100, text=f"Project Momentum (30% weight): {metrics['project_momentum_score']}%")
            st.progress(metrics["weekly_commitment_score"] / 100, text=f"Weekly Commitment (20% weight): {metrics['weekly_commitment_score']}%")

    if metrics["benchmarks"]:
        with st.container(border=True):
            st.subheader("Skill Proficiency vs. Target Benchmark")
            df = pd.DataFrame(metrics["benchmarks"])
            st.bar_chart(
                df.set_index("skill")[["current", "benchmark"]],
                color=["#2563EB", "#94A3B8"],
                horizontal=True,
            )

    col_left, col_right = st.columns(2, gap="medium")
    audit = analysis.get("momentumAudit", {})
    with col_left:
        with st.container(border=True):
            st.subheader("Momentum Audit")
            st.markdown(f"**{audit.get('headline', '')}**")
            st.write(audit.get("summary", ""))
            st.markdown("**Key Strengths**")
            for item in audit.get("strengths", []):
                st.write(f"- {item}")
            st.info(f"Main Bottleneck: {audit.get('bottleneck', '')}")

    approach = analysis.get("studyApproach", {})
    with col_right:
        with st.container(border=True):
            st.subheader("Recommended Study Approach")
            st.markdown(f"**{approach.get('strategyName', '')}**")
            for step in approach.get("principles", []):
                st.write(f"- {step}")
            st.caption(f"Weekly rhythm: {approach.get('weeklyRhythm', '')}")

    sk_left, sk_right = st.columns(2, gap="medium")
    with sk_left:
        with st.container(border=True):
            st.subheader(f"Existing Skills ({len(analysis.get('existingSkills', []))})")
            for s in analysis.get("existingSkills", []):
                st.write(f"- **{s.get('name')}** — {s.get('evidence', '')}")
    with sk_right:
        with st.container(border=True):
            st.subheader(f"Missing Skills ({len(analysis.get('missingSkills', []))})")
            for s in analysis.get("missingSkills", []):
                badge = "HIGH" if s.get("priority") == "high" else "MED"
                st.write(f"- `[{badge}]` **{s.get('name')}** — {s.get('why', '')}")


def render_roadmap(user_id: int) -> None:
    profile = st.session_state.workspace.get("profile")
    analysis = st.session_state.workspace.get("analysis")
    if not profile or not analysis:
        st.info("Generate a diagnosis first to see your personalized roadmap.")
        return

    st.header("Interactive Roadmap & Portfolio Projects")

    with st.container(border=True):
        with st.form("customize_roadmap_form", clear_on_submit=True):
            instruction = st.text_input(
                "Want to tweak this plan? Tell the AI what to change...",
                placeholder="Example: Skip Python basics and focus more on SQL + Data Science projects",
            )
            apply_btn = st.form_submit_button("Customize Roadmap", type="primary")
        if apply_btn and instruction.strip():
            with st.spinner("Updating your roadmap..."):
                try:
                    updated = ai_service.customize_roadmap(profile, analysis, instruction.strip())
                    analysis["roadmap"] = updated.get("roadmap", analysis.get("roadmap", []))
                    analysis["projects"] = updated.get("projects", analysis.get("projects", []))
                    db.save_analysis(user_id, analysis, [])
                    st.session_state.workspace["analysis"] = analysis
                    st.session_state.workspace["completed_ids"] = []
                    st.success(updated.get("note", "Roadmap updated!"))
                    st.rerun()
                except Exception as exc:
                    st.error(f"Could not customize roadmap: {exc}")

    roadmap = analysis.get("roadmap", [])
    completed_set = set(st.session_state.workspace.get("completed_ids", []))
    all_task_ids = [t["id"] for w in roadmap for t in w.get("tasks", [])]
    done_count = sum(1 for tid in all_task_ids if tid in completed_set)
    total_count = len(all_task_ids)
    pct = (done_count / total_count) if total_count else 0.0

    st.progress(pct, text=f"Progress: {done_count} / {total_count} tasks completed ({round(pct * 100)}%)")

    new_completed: list[str] = []
    for week in roadmap:
        with st.container(border=True):
            st.subheader(f"Week {week.get('week')}: {week.get('theme')}")
            st.caption(week.get("focus", ""))
            for task in week.get("tasks", []):
                tid = task["id"]
                checked = st.checkbox(
                    f"{task.get('title')} ({task.get('estHours', 2)} hrs)",
                    value=tid in completed_set,
                    key=f"task_{tid}",
                )
                if checked:
                    new_completed.append(tid)

    if set(new_completed) != completed_set:
        st.session_state.workspace["completed_ids"] = new_completed
        db.update_completed_ids(user_id, new_completed)
        st.rerun()

    st.subheader("Tailored Portfolio Projects")
    proj_cols = st.columns(2, gap="medium")
    for idx, proj in enumerate(analysis.get("projects", [])[:2]):
        with proj_cols[idx]:
            with st.container(border=True):
                st.markdown(f"### {proj.get('title')}")
                st.caption(f"{proj.get('difficulty', 'Intermediate')} · ~{proj.get('estWeeks', 2)} weeks")
                st.write(proj.get("summary", ""))
                skills = proj.get("skillsUsed", [])
                if skills:
                    st.write("**Skills:** " + ", ".join(skills))


def render_mentor(user_id: int) -> None:
    profile = st.session_state.workspace.get("profile")
    analysis = st.session_state.workspace.get("analysis")

    st.header("AI Career Mentor")

    top_left, top_right = st.columns([2, 1])
    with top_left:
        persona_choice = st.radio(
            "Mentor Persona",
            options=list(PERSONA_LABELS.keys()),
            format_func=lambda k: PERSONA_LABELS[k],
            horizontal=True,
            index=list(PERSONA_LABELS.keys()).index(st.session_state.persona),
        )
        st.session_state.persona = persona_choice
    with top_right:
        if st.button("Clear Chat History", use_container_width=True):
            db.clear_messages(user_id)
            st.session_state.workspace["messages"] = []
            st.rerun()

    messages = st.session_state.workspace.get("messages", [])
    for idx, msg in enumerate(messages):
        with st.chat_message(msg["role"]):
            st.write(msg["content"])
            suggested = msg.get("suggested_roadmap")
            if msg["role"] == "assistant" and suggested and analysis is not None:
                instruction = suggested.get("instruction") if isinstance(suggested, dict) else str(suggested)
                if instruction and st.button(
                    "Apply Suggested Changes to Roadmap",
                    key=f"apply_sug_{idx}",
                ):
                    with st.spinner("Applying suggested roadmap changes..."):
                        try:
                            updated = ai_service.customize_roadmap(profile or {}, analysis, instruction)
                            analysis["roadmap"] = updated.get("roadmap", analysis.get("roadmap", []))
                            analysis["projects"] = updated.get("projects", analysis.get("projects", []))
                            db.save_analysis(user_id, analysis, [])
                            st.session_state.workspace["analysis"] = analysis
                            st.session_state.workspace["completed_ids"] = []
                            st.success("Roadmap Section Updated!")
                        except Exception as exc:
                            st.error(f"Could not apply changes: {exc}")

    prompt = st.chat_input("Ask your mentor for advice (or say 'update the roadmap to...' to apply changes)")
    if prompt:
        db.append_message(user_id, "user", prompt, st.session_state.persona)
        messages.append(
            {"role": "user", "content": prompt, "persona": st.session_state.persona}
        )
        with st.spinner("Thinking..."):
            try:
                res = ai_service.chat_with_mentor(
                    st.session_state.persona,
                    prompt,
                    messages,
                    profile,
                    analysis,
                )
                reply = res.get("reply", "Let's focus on one clear next step this week.")
                suggestion_text = res.get("suggestedRoadmapInstruction")
                suggested_obj = {"instruction": suggestion_text} if suggestion_text else None

                if res.get("applyRoadmapNow") and analysis is not None:
                    updated = ai_service.customize_roadmap(profile or {}, analysis, prompt)
                    analysis["roadmap"] = updated.get("roadmap", analysis.get("roadmap", []))
                    analysis["projects"] = updated.get("projects", analysis.get("projects", []))
                    db.save_analysis(user_id, analysis, [])
                    st.session_state.workspace["analysis"] = analysis
                    st.session_state.workspace["completed_ids"] = []
                    reply += "\n\nRoadmap Section Updated!"
                    suggested_obj = None

                db.append_message(
                    user_id,
                    "assistant",
                    reply,
                    st.session_state.persona,
                    suggested_roadmap=suggested_obj,
                )
                load_user_workspace(user_id)
                st.session_state.nav = "AI Career Mentor"
                st.rerun()
            except Exception as exc:
                st.error(f"Mentor error: {exc}")


def main() -> None:
    init_session_state()

    if not st.session_state.user:
        render_auth_screen()
        return

    user = st.session_state.user
    with st.sidebar:
        st.title("PathFinder AI")
        st.caption("Career Development Dashboard")
        st.divider()
        pages = [
            "Diagnostic Intake",
            "Diagnosis & Readiness",
            "Roadmap & Projects",
            "AI Career Mentor",
        ]
        st.session_state.nav = st.radio(
            "Navigation",
            pages,
            index=pages.index(st.session_state.nav),
            label_visibility="collapsed",
        )
        st.divider()
        st.write(f"**{user['full_name']}**")
        st.caption(user["email"])
        if st.button("Sign Out", use_container_width=True):
            st.session_state.user = None
            st.session_state.workspace = {
                "profile": None,
                "analysis": None,
                "completed_ids": [],
                "messages": [],
            }
            st.rerun()

    page = st.session_state.nav
    if page == "Diagnostic Intake":
        render_intake(user["id"])
    elif page == "Diagnosis & Readiness":
        render_diagnosis()
    elif page == "Roadmap & Projects":
        render_roadmap(user["id"])
    else:
        render_mentor(user["id"])


if __name__ == "__main__":
    main()
