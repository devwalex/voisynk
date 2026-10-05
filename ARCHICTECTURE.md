# Voisynk Architecture

> Day 2 Architecture Decision
> Status: Approved for MVP
> Purpose: Define the boundaries that keep Voisynk extensible without over-engineering the MVP.

---

## 1. Architecture Goal

Voisynk is a general reading tool.

The core product experience is:

```text
Text → Speech → Word Timing → Playback → Word Highlighting
```

The architecture must allow Voisynk to eventually read text from different sources and run on different platforms without rewriting the core reading experience.

The most important architectural principle is:

> **Voisynk Core must not depend on where text came from or where it is being displayed.**

---

# 2. High-Level Architecture

```text
                         INPUT SOURCES
                              │
          ┌───────────────────┼───────────────────┐
          │                   │                   │
         Text                PDF                 Web
          │                   │                   │
      Clipboard             OCR              Terminal
          │                   │                   │
          └───────────────────┴───────────────────┘
                              │
                              ▼
                             TEXT
                              │
                              ▼
                  ┌─────────────────────┐
                  │    VOISYNK CORE     │
                  │                     │
                  │ Text Processing     │
                  │ Speech              │
                  │ Word Timing         │
                  │ Playback            │
                  │ Reading State       │
                  └──────────┬──────────┘
                             │
                             ▼
                       PRESENTATION
                             │
               ┌─────────────┼─────────────┐
               ▼             ▼             ▼
            Desktop       Browser       Terminal
```

The architecture has three major areas:

1. **Input Sources**
2. **Voisynk Core**
3. **Presentation**

---

# 3. Core Architectural Principle

## Source Independence

The Core should only understand normalized text.

For example:

```text
PDF
 ↓
PDF Adapter
 ↓
Text
 ↓
Voisynk Core
```

The Core should not need to know that the text came from a PDF.

The same principle applies to:

```text
Web page
 ↓
Web Adapter
 ↓
Text
 ↓
Voisynk Core
```

```text
Image
 ↓
OCR Adapter
 ↓
Text
 ↓
Voisynk Core
```

```text
Terminal
 ↓
Terminal Adapter
 ↓
Text
 ↓
Voisynk Core
```

This allows new input sources to be added without changing the fundamental reading experience.

---

# 4. Voisynk Core

The Core represents the actual reading experience.

It should contain capabilities that are fundamental to reading text aloud and synchronizing it with the user's view.

## Core Responsibilities

```text
Text
Text Processing
Text Segmentation
Speech
Word Timing
Playback
Reading State
Reading Controls
```

Conceptually:

```text
Text
 ↓
Text Processing
 ↓
Speech Generation
 ↓
Word Timing
 ↓
Audio
 ↓
Playback
 ↓
Reading State
```

The Core should not contain platform-specific UI or input-source-specific logic.

---

# 5. What Belongs in Core

The following concepts belong to the Core:

### Text

The normalized text that Voisynk needs to read.

### Text Processing

Responsible for preparing text for reading.

Examples:

```text
Paragraphs
Sentences
Words
```

### Speech

Responsible for turning text into speech through a Speech Engine.

### Word Timing

Represents when individual words are spoken.

Example:

```text
Hello → 0.00s - 0.42s
world → 0.42s - 0.81s
this  → 0.81s - 1.05s
```

### Playback

Responsible for:

```text
Play
Pause
Resume
Stop
Seek
Speed
```

### Reading State

Represents the current reading position.

Conceptually:

```text
ReadingState

document
currentWord
currentSentence
position
isPlaying
speed
```

The UI can use this state to determine what should currently be highlighted.

---

# 6. What Does NOT Belong in Core

The Core should not directly depend on:

```text
PDF
Chrome
React
Next.js
Electron
Swift
Android
iOS
HTML
CSS
DOM
```

These are implementation or platform concerns.

For example, the Core should not contain:

```text
if (source === "pdf") {
    ...
}
```

or:

```text
document.querySelector(...)
```

or:

```text
React.useState(...)
```

The Core should remain independent from these technologies.

---

# 7. Input Adapters

An Input Adapter converts an external source into normalized text that Voisynk Core understands.

Conceptually:

```text
External Source
      ↓
Input Adapter
      ↓
Text
      ↓
Voisynk Core
```

## Future Input Adapters

```text
PlainTextAdapter
ClipboardAdapter
PDFAdapter
WebAdapter
OCRAdapter
TerminalAdapter
```

For example:

```text
PDF
 ↓
PDFAdapter
 ↓
TextDocument
 ↓
Voisynk Core
```

The PDF-specific logic belongs entirely inside the PDF adapter.

---

# 8. MVP Input

The MVP only needs plain text.

```text
User
 ↓
Paste / Enter Text
 ↓
Voisynk Core
```

No PDF, OCR, browser, terminal, or screen capture is required for the MVP.

These are future capabilities.

---

# 9. Speech Engine

Voisynk should not tightly couple the Core to a specific TTS model.

The Core should depend on a **Speech Engine capability**.

Conceptually:

```text
                Speech Engine
                      │
          ┌───────────┼───────────┐
          ▼           ▼           ▼
        Piper       Qwen3-TTS   Future TTS
```

The Core should be able to request:

```text
"Generate speech for this text."
```

without knowing how the speech is generated.

---

# 10. Speech Engine Replaceability

Replacing one TTS engine should not require rewriting the Core.

For example:

```text
Before:

Voisynk Core
     ↓
Piper
```

can become:

```text
After:

Voisynk Core
     ↓
Qwen3-TTS
```

The Core remains unchanged.

The implementation behind the Speech Engine changes.

This is important because Voisynk may eventually support:

```text
Piper
Kokoro
Qwen3-TTS
Custom Voices
Voice Cloning
Other local TTS engines
```

---

# 11. Word Timing Is a First-Class Concept

Voisynk is not simply a text-to-speech application.

The core experience is:

```text
Text
 +
Audio
 +
Word Timing
```

A Speech Result should conceptually contain:

```text
SpeechResult

audio

words:
    text
    start
    end
```

Example:

```text
{
    audio: ...,

    words: [
        {
            text: "Hello",
            start: 0.00, vcba
            end: 0.42
        },
        {
            text: "world",
            start: 0.42,
            end: 0.81
        }
    ]
}
```

The UI does not need to understand how these timings were generated.

It only needs to know:

```text
current playback time
+
word timings
```

From that, it can determine which word should be highlighted.

---

# 12. Playback

Playback is a Core capability.

The UI should not directly implement the reading logic.

The UI can request operations such as:

```text
play()
pause()
resume()
stop()
setSpeed(1.5)
```

The Core manages the reading state and playback behavior.

This allows different platforms to provide different interfaces while sharing the same reading logic.

---

# 13. Presentation Layer

Presentation is responsible for showing the reading experience to the user.

Examples:

```text
Desktop UI
Browser UI
Terminal UI
Mobile UI
```

The presentation layer should consume Core state rather than reimplement Core behavior.

For example:

```text
Voisynk Core
     │
     │ currentWord = 17
     ▼
Desktop UI
     │
     ▼
Highlight word 17
```

A terminal interface could consume the same state:

```text
Voisynk Core
     │
     │ currentWord = 17
     ▼
Terminal UI
     │
     ▼
Highlight word 17
```

The Core remains the same.

---

# 14. Full Data Flow

## MVP

```text
                 USER
                   │
                   ▼
              Plain Text
                   │
                   ▼
          ┌────────────────┐
          │  VOISYNK CORE  │
          │                │
          │ Text Processing│
          │ Speech         │
          │ Timing         │
          │ Playback       │
          │ Reading State  │
          └───────┬────────┘
                  │
                  ▼
             Presentation
                  │
                  ▼
          Word Highlighting
```

## Future

```text
                         INPUT SOURCES
                              │
       ┌──────────┬───────────┼───────────┬──────────┐
       ▼          ▼           ▼           ▼          ▼
      Text       PDF         Web         Image    Terminal
       │          │           │           │          │
       └──────────┴───────────┴───────────┴──────────┘
                              │
                              ▼
                         TextDocument
                              │
                              ▼
                  ┌─────────────────────┐
                  │    VOISYNK CORE     │
                  │                     │
                  │ Text Processing     │
                  │ Speech              │
                  │ Word Timing         │
                  │ Playback            │
                  │ Reading State       │
                  └──────────┬──────────┘
                             │
                             ▼
                       Presentation
                             │
                ┌────────────┼────────────┐
                ▼            ▼            ▼
             Desktop      Browser      Terminal
```

---

# 15. Future Speech Architecture

```text
                    VOISYNK CORE
                         │
                         ▼
                   Speech Engine
                         │
          ┌──────────────┼──────────────┐
          ▼              ▼              ▼
        Piper          Kokoro        Qwen3-TTS
                                         │
                                         ▼
                                   Future Voice
                                   Capabilities
                                         │
                              ┌──────────┼──────────┐
                              ▼          ▼          ▼
                         Custom Voice  Voice Clone  Styles
```

Voice cloning is a future capability.

It is intentionally not part of the MVP.

The architecture should make it possible to add later without changing the reading experience.

---

# 16. Target Project Structure

The following represents the architectural direction, not necessarily the exact MVP folder structure.

```text
voisynk/
│
├── core/
│   ├── text/
│   ├── speech/
│   ├── timing/
│   ├── playback/
│   └── reader/
│
├── adapters/
│   ├── input/
│   │   ├── text/
│   │   ├── clipboard/
│   │   ├── pdf/
│   │   ├── web/
│   │   └── ocr/
│   │
│   └── speech/
│       ├── piper/
│       ├── kokoro/
│       └── qwen/
│
├── interfaces/
│   ├── desktop/
│   ├── browser/
│   └── terminal/
│
├── docs/
│
└── README.md
```

This structure is a conceptual target.

Do not create every directory before it is needed.

> **Architecture should guide implementation, not become bureaucracy.**

---

# 17. Architectural Decisions

| Decision            | Choice                                                     |
| ------------------- | ---------------------------------------------------------- |
| Core responsibility | Reading experience                                         |
| Input dependency    | None                                                       |
| Text source         | Input Adapter                                              |
| TTS dependency      | Speech Engine                                              |
| Word timing         | First-class Core concept                                   |
| Playback            | Core capability                                            |
| Reading state       | Core capability                                            |
| UI                  | Separate from Core                                         |
| Platform            | Separate from Core                                         |
| PDF                 | Future Input Adapter                                       |
| Browser             | Future Input Adapter                                       |
| OCR                 | Future Input Adapter                                       |
| Terminal            | Future Input/Presentation capability                       |
| Mobile              | Future Presentation                                        |
| Voice cloning       | Future Speech Engine capability                            |
| MVP input           | Plain text                                                 |
| MVP                 | Offline text-to-speech with synchronized word highlighting |

---

# 18. Core Rules

These rules should be treated as architectural constraints.

### Rule 1: Core does not know the source

```text
PDF → Text
Web → Text
OCR → Text
Clipboard → Text
```

The Core receives text.

---

### Rule 2: Core does not know the platform

The Core should not depend on:

```text
macOS
Windows
Linux
Android
iOS
Browser
Terminal
```

---

### Rule 3: Core does not depend on a specific TTS model

```text
Core → Speech Engine → TTS implementation
```

Not:

```text
Core → Qwen3-TTS
```

---

### Rule 4: Word timing is part of the reading experience

Voisynk must preserve the relationship between:

```text
Text
Audio
Time
```

---

### Rule 5: Do not build future features prematurely

The architecture should allow future features without implementing them now.

Future capabilities include:

```text
PDF
Web
OCR
Clipboard
Terminal
Mobile
Voice Cloning
Custom Voices
```

They are not MVP requirements.

---

# 19. The Three Most Important Boundaries

If the entire architecture becomes difficult to remember, remember these three:

## Boundary 1: Input

```text
Anything → Text → Core
```

## Boundary 2: Speech

```text
Core → Speech Engine → TTS Model
```

## Boundary 3: Presentation

```text
Core → State/Events → UI
```

Together:

```text
             INPUT
               │
               ▼
              TEXT
               │
               ▼
        ┌──────────────┐
        │ VOISYNK CORE │
        └──────┬───────┘
               │
          ┌────┴─────┐
          ▼          ▼
      Speech      State/Events
          │          │
          ▼          ▼
       Audio         UI
```

---

# 20. Day 2 Architecture Summary

Voisynk's architecture is built around one central idea:

> **The reading experience is the Core. Everything else is an adapter, implementation, or presentation around it.**

This means:

```text
PDF support
```

should add a PDF adapter, not modify the fundamental reading engine.

```text
Qwen3-TTS
```

should replace or implement a Speech Engine, not require rewriting the Core.

```text
Android
```

should provide a new presentation layer, not require rewriting the reading logic.

```text
Browser
```

should provide a new interface/input integration, not redefine the Core.

The architecture therefore aims for:

```text
Source Independent
        +
Speech Engine Replaceable
        +
Platform Independent
        +
Word-Level Synchronization
        =
Extensible Voisynk Core
```

