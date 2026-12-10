"""Canonical skill taxonomy and synonym normalization."""

from __future__ import annotations

import re
from typing import Iterable

SYNONYM_MAP: dict[str, str] = {
    # Cloud & Infrastructure
    "k8s": "Kubernetes",
    "kubernetes": "Kubernetes",
    "kube": "Kubernetes",
    "k8s cluster": "Kubernetes",
    "docker": "Docker",
    "containers": "Docker",
    "containerization": "Docker",
    "aws": "AWS",
    "aws cloud": "AWS",
    "amazon web services": "AWS",
    "gcp": "Google Cloud",
    "google cloud": "Google Cloud",
    "google cloud platform": "Google Cloud",
    "azure": "Microsoft Azure",
    "microsoft azure": "Microsoft Azure",
    "terraform": "Terraform",
    "iac": "Infrastructure as Code",
    "infrastructure as code": "Infrastructure as Code",
    "devops": "DevOps",
    "ci/cd": "CI/CD",
    "cicd": "CI/CD",
    "continuous integration": "CI/CD",
    # Languages
    "js": "JavaScript",
    "javascript": "JavaScript",
    "ecmascript": "JavaScript",
    "ts": "TypeScript",
    "typescript": "TypeScript",
    "py": "Python",
    "python": "Python",
    "python3": "Python",
    "golang": "Go",
    "go": "Go",
    "go lang": "Go",
    "java": "Java",
    "cpp": "C++",
    "c++": "C++",
    "c": "C",
    "cs": "C#",
    "csharp": "C#",
    "c#": "C#",
    "rust": "Rust",
    "ruby": "Ruby",
    "php": "PHP",
    "swift": "Swift",
    "kotlin": "Kotlin",
    # Web & Backend Frameworks
    "node": "Node.js",
    "nodejs": "Node.js",
    "node.js": "Node.js",
    "react": "React",
    "reactjs": "React",
    "react.js": "React",
    "next": "Next.js",
    "nextjs": "Next.js",
    "next.js": "Next.js",
    "vue": "Vue.js",
    "vuejs": "Vue.js",
    "vue.js": "Vue.js",
    "angular": "Angular",
    "angularjs": "Angular",
    "express": "Express.js",
    "expressjs": "Express.js",
    "nestjs": "NestJS",
    "fastapi": "FastAPI",
    "fast api": "FastAPI",
    "django": "Django",
    "flask": "Flask",
    "spring": "Spring Boot",
    "springboot": "Spring Boot",
    "spring boot": "Spring Boot",
    "tailwind": "Tailwind CSS",
    "tailwindcss": "Tailwind CSS",
    "css": "CSS",
    "html": "HTML",
    "ui": "UI/UX",
    "ux": "UI/UX",
    "ui/ux": "UI/UX",
    "ui ux": "UI/UX",
    "ui/ux design": "UI/UX",
    "figma": "Figma",
    "design systems": "Design Systems",
    "graphql": "GraphQL",
    "gql": "GraphQL",
    "rest": "REST APIs",
    "restful": "REST APIs",
    "rest api": "REST APIs",
    "rest apis": "REST APIs",
    "api": "REST APIs",
    "apis": "REST APIs",
    "backend": "Backend Development",
    "backend development": "Backend Development",
    "backend engineering": "Backend Development",
    "frontend": "Frontend Development",
    "frontend development": "Frontend Development",
    "frontend engineering": "Frontend Development",
    "web development": "Web Development",
    # Core CS, Databases & Architecture
    "dsa": "Data Structures and Algorithms",
    "data structures": "Data Structures and Algorithms",
    "algorithms": "Data Structures and Algorithms",
    "data structures and algorithms": "Data Structures and Algorithms",
    "data structures & algorithms": "Data Structures and Algorithms",
    "competitive programming": "Competitive Programming",
    "competitiveprogramming": "Competitive Programming",
    "leetcode": "Data Structures and Algorithms",
    "system design": "System Design",
    "system architecture": "System Design",
    "sys design": "System Design",
    "hlld": "System Design",
    "lld": "Low-Level Design",
    "low level design": "Low-Level Design",
    "low-level design": "Low-Level Design",
    "distributed systems": "Distributed Systems",
    "distributed computing": "Distributed Systems",
    "microservices": "Microservices",
    "microservice architecture": "Microservices",
    "sql": "SQL",
    "database": "Databases",
    "databases": "Databases",
    "database engineering": "Databases",
    "relational database": "SQL",
    "relational databases": "SQL",
    "postgres": "PostgreSQL",
    "postgresql": "PostgreSQL",
    "pgsql": "PostgreSQL",
    "sqlite": "SQLite",
    "mongo": "MongoDB",
    "mongodb": "MongoDB",
    "mysql": "MySQL",
    "redis": "Redis",
    "caching": "Redis",
    "kafka": "Apache Kafka",
    "apache kafka": "Apache Kafka",
    "spark": "Apache Spark",
    "apache spark": "Apache Spark",
    "pyspark": "Apache Spark",
    # AI & ML
    "ml": "Machine Learning",
    "machine learning": "Machine Learning",
    "dl": "Deep Learning",
    "deep learning": "Deep Learning",
    "ai": "Artificial Intelligence",
    "artificial intelligence": "Artificial Intelligence",
    "genai": "Generative AI",
    "generative ai": "Generative AI",
    "llm": "Large Language Models",
    "llms": "Large Language Models",
    "large language models": "Large Language Models",
    "nlp": "Natural Language Processing",
    "natural language processing": "Natural Language Processing",
    "cv": "Computer Vision",
    "computer vision": "Computer Vision",
    "data science": "Data Science",
    "pandas": "Pandas",
    "numpy": "NumPy",
    "pytorch": "PyTorch",
    "tensorflow": "TensorFlow",
    "scikit": "Scikit-Learn",
    "scikit-learn": "Scikit-Learn",
    "onnx": "ONNX",
    # Career & Interviews
    "interview prep": "Interview Preparation",
    "interview preparation": "Interview Preparation",
    "interviews": "Interview Preparation",
    "product-based company interviews": "Interview Preparation",
    "product company interviews": "Interview Preparation",
    "mock interview": "Interview Preparation",
    "mock interviews": "Interview Preparation",
    "resume review": "Resume Review",
    "cv review": "Resume Review",
    "product strategy": "Product Strategy",
    "product management": "Product Management",
    "pm": "Product Management",
}

# Canonical skills that represent SQL/database synergy when matching "Databases" vs "PostgreSQL"/"SQL"
RELATED_SKILL_GROUPS: dict[str, set[str]] = {
    "Databases": {"SQL", "PostgreSQL", "MySQL", "MongoDB", "SQLite", "Redis"},
    "SQL": {"Databases", "PostgreSQL", "MySQL", "SQLite"},
    "Backend Development": {"FastAPI", "Django", "Flask", "Node.js", "Spring Boot", "REST APIs", "System Design", "Microservices"},
    "Frontend Development": {"React", "Next.js", "Vue.js", "Angular", "JavaScript", "TypeScript", "CSS", "HTML", "UI/UX"},
    "Artificial Intelligence": {"Machine Learning", "Deep Learning", "Natural Language Processing", "Large Language Models", "Generative AI"},
    "Machine Learning": {"Deep Learning", "Artificial Intelligence", "PyTorch", "TensorFlow", "Scikit-Learn", "Data Science"},
}


def normalize_skill(skill: str | None) -> str:
    """Normalize a raw skill string into its canonical taxonomy label."""
    if not skill or not isinstance(skill, str):
        return ""

    raw = skill.strip()
    if not raw:
        return ""

    lowered = raw.lower()
    if lowered in SYNONYM_MAP:
        return SYNONYM_MAP[lowered]

    cleaned = re.sub(r"[._/\-\s]+", " ", lowered).strip()
    if cleaned in SYNONYM_MAP:
        return SYNONYM_MAP[cleaned]

    compact = cleaned.replace(" ", "")
    if compact in SYNONYM_MAP:
        return SYNONYM_MAP[compact]

    # Preserve casing of short acronyms or dotted identifiers if already mixed-case
    if any(ch.isupper() for ch in raw):
        return raw
    return " ".join(word.capitalize() for word in raw.split())


def normalize_skills(skills: Iterable[str] | None) -> list[str]:
    """Normalize and deduplicate an iterable of skills while preserving order."""
    if not skills:
        return []
    seen: set[str] = set()
    result: list[str] = []
    for item in skills:
        norm = normalize_skill(item)
        if norm and norm not in seen:
            seen.add(norm)
            result.append(norm)
    return result


def compute_skill_match(
    desired_skills: Iterable[str],
    mentor_skills: Iterable[str],
) -> tuple[float, list[str]]:
    """Compute desired-skill coverage score in [0.0, 1.0] and list of matched skills.

    Exact canonical matches receive full credit (1.0); closely related database/stack
    synonyms (e.g., Databases <-> PostgreSQL/SQL) receive partial credit (0.6).
    """
    desired_norm = normalize_skills(desired_skills)
    mentor_norm = normalize_skills(mentor_skills)

    if not desired_norm:
        return 0.0, []
    if not mentor_norm:
        return 0.0, []

    mentor_set = set(mentor_norm)
    matched: list[str] = []
    credit_sum = 0.0

    for skill in desired_norm:
        if skill in mentor_set:
            credit_sum += 1.0
            if skill not in matched:
                matched.append(skill)
            continue

        # Check related skill group credit without fabricating unrelated matches
        related = RELATED_SKILL_GROUPS.get(skill, set())
        overlap = [m for m in mentor_norm if m in related]
        if overlap:
            credit_sum += 0.6
            for m in overlap:
                if m not in matched:
                    matched.append(m)

    score = min(1.0, credit_sum / len(desired_norm))
    return float(score), matched


INDUSTRY_ALIASES: dict[str, set[str]] = {
    "technology": {"tech", "software", "it", "computer science", "technology"},
    "financial technology": {"fintech", "finance", "banking", "payments", "financial technology"},
    "cloud infrastructure": {"cloud", "devops", "infrastructure", "aws", "sre", "cloud infrastructure"},
    "artificial intelligence": {"ai", "ml", "machine learning", "deep learning", "genai", "artificial intelligence"},
    "data science": {"data", "analytics", "big data", "bi", "data engineering", "data science"},
    "product management": {"pm", "product", "product strategy", "product management"},
    "cybersecurity": {"security", "infosec", "cyber", "cybersecurity"},
    "design": {"ui", "ux", "product design", "design", "ui/ux"},
}


def matches_industry_filter(mentor_industry: str | None, filter_industry: str | None) -> bool:
    """Match industry filter with canonical alias support (e.g. FinTech <-> Financial Technology)."""
    if not filter_industry or filter_industry.strip().lower() == "all":
        return True
    if not mentor_industry:
        return False

    m_low = mentor_industry.strip().lower()
    f_low = filter_industry.strip().lower()
    if f_low in m_low or m_low in f_low:
        return True

    for canonical, aliases in INDUSTRY_ALIASES.items():
        if f_low == canonical or f_low in aliases:
            if m_low == canonical or any(alias in m_low for alias in aliases):
                return True
    return False

