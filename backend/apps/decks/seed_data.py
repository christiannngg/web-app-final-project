"""The demo content the `seed` command creates: 3 decks and 40 cards, in 2 folders, with tags.

Plain data, so it can be read and changed without touching the command. A card is
(front, back, hint); a back may have line breaks.
"""

FOLDERS = ["Languages", "Geography"]

DECKS = [
    {
        "title": "Spanish basics",
        "description": "Everyday words and phrases for a first week in a Spanish-speaking country.",
        "folder": "Languages",
        "tags": ["beginner", "vocabulary"],
        "cards": [
            ("hello", "hola", ""),
            ("goodbye", "adiós", ""),
            ("please", "por favor", ""),
            ("thank you", "gracias", ""),
            ("you're welcome", "de nada", "Literally: it's nothing"),
            ("excuse me", "perdón\ndisculpe", "The first is for bumping into someone"),
            ("good morning", "buenos días", ""),
            ("good night", "buenas noches", ""),
            ("How are you?", "¿Cómo estás?", "Informal"),
            ("My name is...", "Me llamo...", ""),
            ("Where is the bathroom?", "¿Dónde está el baño?", ""),
            ("How much does it cost?", "¿Cuánto cuesta?", ""),
            ("I don't understand", "No entiendo", ""),
            ("water", "agua", "A feminine word that takes 'el' in the singular"),
        ],
    },
    {
        "title": "World capitals",
        "description": "Capital cities that are easy to mix up.",
        "folder": "Geography",
        "tags": ["beginner", "geography"],
        "cards": [
            ("Capital of Australia", "Canberra", "Not Sydney"),
            ("Capital of Canada", "Ottawa", ""),
            ("Capital of Brazil", "Brasília", "Not Rio de Janeiro"),
            ("Capital of Turkey", "Ankara", "Not Istanbul"),
            ("Capital of Switzerland", "Bern", ""),
            ("Capital of Nigeria", "Abuja", "Lagos was the capital until 1991"),
            ("Capital of New Zealand", "Wellington", ""),
            ("Capital of Morocco", "Rabat", ""),
            ("Capital of Vietnam", "Hanoi", ""),
            ("Capital of Peru", "Lima", ""),
            ("Capital of Kazakhstan", "Astana", ""),
            ("Capital of Myanmar", "Naypyidaw", "Not Yangon"),
            ("Capital of Iceland", "Reykjavik", ""),
        ],
    },
    {
        "title": "Python basics",
        "description": "Core ideas worth knowing without looking them up.",
        "folder": None,  # left unfiled, to show that state
        "tags": ["programming", "beginner"],
        "cards": [
            ("What does len([1, 2, 3]) return?", "3", ""),
            ("How do you start a loop over 0, 1, 2?", "for i in range(3):", ""),
            ("Mutable or immutable: list", "Mutable", "Can be changed in place"),
            ("Mutable or immutable: tuple", "Immutable", ""),
            ("What does 7 // 2 give?", "3\n(floor division)", ""),
            ("What does 'a,b'.split(',') return?", "['a', 'b']", ""),
            ("Which keyword defines a function?", "def", ""),
            ("What does None mean?", "The absence of a value", ""),
            ("How do you read a file safely?", "with open(path) as f:\n    text = f.read()", ""),
            ("What is a dictionary?", "A collection of key-value pairs", "Looked up by key"),
            ("How do you catch an error?", "try:\n    ...\nexcept ValueError:\n    ...", ""),
            ("What does 'x is None' check?", "Whether x is the None object itself", ""),
            (
                "What does list(set([1, 1, 2])) do?",
                "Removes repeats: [1, 2]",
                "Order isn't promised",
            ),
        ],
    },
]
