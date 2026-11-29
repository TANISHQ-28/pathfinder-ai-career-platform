# PathFinder AI — Intelligent Career Development Companion

> **Mandatory Working Project Demo Video:** [Watch Live Project Walkthrough on Google Drive](https://drive.google.com/file/d/1uRMM_DHYT18LCSnOXSWY19mHH5jL58WS/view?usp=drive_link)

---

## Problem Statement & Solution Overview
Many students and fresh graduates struggle to decide which technology career path to pursue, waste months watching scattered tutorials without direction, and lack a clear way to measure if they are becoming industry-ready.

**PathFinder AI** moves beyond static, generic career advice by acting as a diagnostic, adaptive career companion. Built during the **UnsaidTalks AI-Powered Career Development Hackathon**, the platform evaluates a student's actual past learning momentum, identifies skill gaps across multiple target roles, generates an interactive roadmap, and provides a voice-enabled AI mentor.

---

## Key Features Implemented in This MVP

1. **Diagnostic-First Onboarding (`DiagnosticOnboarding`)**
   - Supports **Resume/Document Upload** (PDF/TXT/Image) as well as free-text input where students describe what they have actually studied or built in recent months and their biggest bottlenecks.
   - Allows **multi-select target career roles** (e.g., preparing simultaneously for *AI/ML Engineer*, *Data Scientist*, and *Software Engineer*).

2. **Data Science Predictive Career Readiness Engine (`DiagnosisSection`)**
   - **Predictive Career Readiness Score (0%–100%):** A weighted analytical scoring model that evaluates skill overlap against target role benchmarks, hands-on project consistency from recent activity, and weekly study commitment.
   - **Estimated Time-to-Job-Ready & "What-If" Simulator:** Predicts how many weeks it will take to reach 85%+ industry readiness at the student's current pace, complete with an interactive **weekly study-hours slider** to simulate how extra effort accelerates readiness.
   - **Visual Skill-Gap Breakdown:** Compares current proficiency against target industry requirements to highlight exact missing skills.

3. **Interactive Personalized Roadmap & Portfolio Projects (`RoadmapSection`)**
   - Generates a structured, week-by-week learning roadmap tailored to the student's baseline and available weekly hours.
   - Features interactive task checkboxes that dynamically update a live completion progress bar, alongside tailored portfolio project recommendations.

4. **Voice-Enabled Multi-Persona AI Career Mentor (`MentorSection`)**
   - **Three Distinct Mentor Personas:** Switch between **Friendly Senior Mentor**, **Strict Teacher Mode**, and **Future You (5 Years Ahead)**—each with custom prompt conditioning and distinct voice pitch/rate modulation.
   - **Hands-Free Voice Interaction:** Uses the browser's Web Speech API (`SpeechRecognition` & `SpeechSynthesis`) for speech-to-text input and spoken AI responses without audio overlap.
   - **Explicit-Trigger Live Roadmap Sync:** Students can brainstorm freely in chat without accidentally overwriting their plan. The roadmap only updates when the user explicitly commands it (e.g., *"update the roadmap"*) or clicks the **Apply Suggested Changes to Roadmap** button.

---

## Tech Stack & AI Tools Used (Transparent Disclosure)
In accordance with hackathon guidelines encouraging transparency around third-party APIs and AI-assisted development ("vibe coding"):
- **AI Prototyping & Code Generation:** Built using **Google AI Studio (Build Mode / Gemini 4 Neon)** for rapid full-stack scaffolding and iterative refinement, combined with custom product architecture, prompt engineering, and data science scoring logic.
- **Data Science & Predictive Analytics:** Weighted **Career Readiness Scoring Algorithm** (Skill Overlap 50%, Hands-on Momentum 30%, Study Commitment 20%), **Time-to-Job-Ready Timeline Projection Model**, and interactive **What-If Weekly Hours Simulation** built in TypeScript.
- **AI & Multimodal Inference:** **Google Gemini API (`gemini-3.8-flash`)** for resume parsing, momentum diagnosis, structured JSON roadmap generation, and persona-driven mentoring.
- **Frontend & UI:** React 18, TypeScript, Tailwind CSS, Vite, and Lucide React icons.
- **Backend / Server:** Node.js / Express (`server.ts`) for API routing and environment handling.
- **Voice Engine:** Browser Web Speech API (`SpeechRecognition` & `SpeechSynthesis`).

---

## Setup & Local Installation Instructions

### Prerequisites
- Node.js (v18 or higher)
- A Google Gemini API Key from [Google AI Studio](https://google.com)

### Steps to Run Locally
1. **Clone the public repository:**
   ```bash
   git clone https://github.com
   cd pathfinder-ai-career-platform
   ```
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Configure environment variables:**
   - Copy `.env.example` to `.env`:
     ```bash
     cp .env.example .env
     ```
   - Add your Gemini API key inside `.env`:
     ```env
     GEMINI_API_KEY=your_google_ai_studio_api_key_here
     ```
4. **Start the application:**
   ```bash
   npm run dev
   ```
5. Open the local URL shown in your terminal (typically `http://localhost:5173` or `http://localhost:3000`).

---

## Future Scope & Planned Enhancements
Due to the single-day hackathon build window, the following planned features were scoped out of this MVP to ensure a fast, stable, crash-free submission, and are next on the development roadmap:

1. **Custom Voice Cloning API Integration (Live 1-on-1 AI Voice):** Integrating neural voice-cloning APIs (such as **OpenVoice** or **ElevenLabs**) so the user can record a short voice sample and have the *"Future You"* mentor speak in their own cloned voice for deeper personal accountability.
2. **Human Mentor Ecosystem & Live 1-on-1 Mentoring:** Expanding the platform beyond AI by onboarding real industry professionals and senior mentors. Mentors will be able to log into the platform, review a student's AI-generated diagnostic report and skill-gap analytics, and conduct live 1-on-1 mentoring sessions directly inside the app.
3. **Advanced Predictive ML Career Modeling:** Training a dedicated machine learning model on historical hiring and skill-transition datasets to provide probabilistic job-placement forecasts and salary-band projections.
4. **Automated Portfolio & Coding Sync:** Connecting GitHub and LeetCode APIs to automatically verify completed projects and update the student's readiness score in real time.

### ``` **With time, I'll work more towards gaining knowledge about Agentic AI, and fine tune this model so that it becomes a dedicated career-counseling specialist.** ```
