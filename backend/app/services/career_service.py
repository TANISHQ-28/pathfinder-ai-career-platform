"""Career Discovery Explorer service for custom role generation via Gemini."""

from __future__ import annotations

from app.schemas.careers import CareerRoleGenerated, CareerRoleSkillReq
from app.services.gemini_client import generate_structured_json


def generate_custom_career_role(
    *,
    title: str,
    category: str,
    description: str = "",
    client=None,
) -> CareerRoleGenerated:
    """Generate structured skill requirements and recommended stack for a custom career title."""
    prompt = (
        f"Define a realistic, practical career competency blueprint for the technology role: \"{title}\" "
        f"(category: {category})."
        f"{f' User context: {description}' if description else ''}\n"
        "Return a concise 1-2 sentence description, 5-7 recommended technologies, and 6 essential skills "
        "with requiredProficiency (integer 55-90), importance ('Core', 'Important', or 'Bonus'), "
        "whyItMatters (1 clear sentence), and suggestedResource (1 practical learning step)."
    )

    generated = generate_structured_json(
        contents=prompt,
        system_instruction=(
            "You design structured, grounded technology career competency blueprints without salary "
            "hype or unverified placement claims."
        ),
        response_model=CareerRoleGenerated,
        client=client,
    )

    sanitized_skills = [
        CareerRoleSkillReq(
            skill=s.skill.strip(),
            requiredProficiency=max(40, min(95, int(s.requiredProficiency))),
            importance=s.importance if s.importance in ("Core", "Important", "Bonus") else "Important",
            whyItMatters=s.whyItMatters.strip(),
            suggestedResource=s.suggestedResource.strip(),
        )
        for s in generated.essentialSkills[:8]
        if s.skill.strip()
    ]

    return CareerRoleGenerated(
        description=(description or generated.description or f"Custom career path for {title}.").strip(),
        recommendedTech=[t.strip() for t in generated.recommendedTech if t.strip()][:8],
        essentialSkills=sanitized_skills,
    )
