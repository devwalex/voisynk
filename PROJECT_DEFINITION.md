# Voisynk

## 1. Vision

Voisynk is a free, open-source, offline reading tool designed to provide a better way to consume digital text.

Voisynk reads text aloud while highlighting the words currently being spoken, allowing the user to listen and visually follow along.

The long-term goal is for Voisynk to work with text from almost anywhere:

* Web pages
* PDFs
* Images
* Screenshots
* Terminal output
* Text files
* Applications
* Clipboard
* Other digital content

Voisynk should eventually work across:

* macOS
* Windows
* Linux
* Web browsers
* Android
* iOS
* Terminal environments

The core reading experience should remain consistent regardless of where the text comes from.

---

## 2. Problem

Digital text is everywhere, but consuming large amounts of it can be difficult or tiring.

Existing text-to-speech tools can read text aloud, but Voisynk aims to provide a more connected reading experience by synchronizing speech with the text being displayed.

The user should be able to:

1. See the text.
2. Hear the text.
3. Follow the text visually as it is being spoken.
4. Control the reading experience.

The system should also work offline so that users can read private or sensitive content without sending it to remote services.

---

## 3. Target Users

Voisynk is a general reading tool.

It is intended for anyone who wants a better way to consume digital text through synchronized audio and visual reading.

Potential users include:

* Developers
* Students
* Researchers
* Writers
* Professionals
* People reading long documents
* People who prefer listening while reading
* People who find long-form digital reading difficult

Voisynk is not exclusively an accessibility product, although accessibility is an important consideration in its design.

---

## 4. Core Experience

The fundamental Voisynk experience is:

```text
Text
  ↓
Voisynk
  ↓
Speech + Word Timing
  ↓
Audio + Synchronized Highlighting
```

For example:

```text
The quick brown fox jumps over the lazy dog.
        ^^^^^
       speaking
```

The highlighted word should follow the audio as naturally and accurately as possible.

The quality of this synchronization is one of the core characteristics of Voisynk.

---

## 5. Core Principles

### 5.1 Offline First

Voisynk should work without an internet connection.

The core reading experience should not depend on a remote server.

### 5.2 Privacy First

User content should remain on the user's device by default.

Voisynk should not require users to upload their documents, images, or other private content to use the core reading functionality.

### 5.3 Free

The core Voisynk experience should be free to use.

### 5.4 Open Source

The source code should be publicly available and inspectable.

Users should be able to understand how their content is processed.

### 5.5 Source Independent

The reading engine should not depend on where the text originated.

Text could come from:

* A browser
* A PDF
* An image
* A terminal
* A text file
* An application
* The clipboard

The core reading system should receive normalized text rather than being tightly coupled to each source.

### 5.6 Word-Level Synchronization

Speech and text should share a common timeline.

Voisynk should know which word is currently being spoken and expose that information to the user interface.

### 5.7 Local-First Intelligence

Where machine learning or AI is required, local execution should be preferred when practical.

The project should avoid making cloud AI a requirement for core functionality.

### 5.8 Extensible

The architecture should allow new text sources, speech engines, interfaces, and platforms to be added without rewriting the core reading engine.

---

## 6. MVP

The first version of Voisynk will intentionally be small.

### Input

Plain text.

### Processing

```text
Plain Text
    ↓
Text Processing
    ↓
Speech Generation
    ↓
Word-Level Timing
```

### Output

```text
Audio
+
Currently Spoken Word
```

### MVP Requirements

The user should be able to:

1. Enter or paste text.
2. Process the text completely offline.
3. Generate speech locally.
4. Play the speech.
5. See the currently spoken word highlighted.
6. Pause and resume playback.
7. Stop playback.
8. Change reading speed.

### MVP Success Criterion

A user can paste a paragraph into Voisynk, press Play, hear it spoken completely offline, and visually follow the text as each word is spoken.

---

## 7. Explicit Non-Goals for the MVP

The following are intentionally excluded from the first version:

* Browser extension
* PDF support
* OCR
* Image reading
* EPUB support
* Terminal integration
* Screen capture
* Mobile applications
* Cloud services
* User accounts
* Authentication
* Payments
* Social features
* AI chatbot functionality
* Device synchronization
* Voice cloning

These are future capabilities, not MVP requirements.

---

## 8. Future Capabilities

Voisynk may eventually support:

### Text Sources

* Browser pages
* PDFs
* EPUB
* Images
* Screenshots
* OCR
* Terminal output
* Text files
* Clipboard
* Applications
* Screen content

### Platforms

* macOS
* Windows
* Linux
* Browser
* Android
* iOS
* Terminal

### Speech

* Multiple local TTS engines
* Custom voices
* User-provided voices
* Voice cloning
* Adjustable speaking styles
* Adjustable speed
* Different languages

### Reading

* Word highlighting
* Sentence highlighting
* Paragraph highlighting
* Auto-scrolling
* Reading position
* Book/document navigation
* Keyboard shortcuts
* Accessibility support

---

## 9. Voice Cloning

Voice cloning is a future capability of Voisynk.

It is not required for the MVP.

The architecture should, however, avoid making the speech engine impossible to replace.

Conceptually:

```text
                Speech Engine
                     │
        ┌────────────┼────────────┐
        ↓            ↓            ↓
   Local TTS     Custom Voice   Voice Clone
```

The reading engine should care about the speech interface and timing information rather than being tightly coupled to one specific TTS implementation.

---

## 10. Long-Term Product Goal

The long-term goal is:

> **If text can be accessed by a device, Voisynk should eventually be able to read it.**

The user should not need to think about where the text came from.

They should simply be able to say:

> "Read this."

Voisynk should handle the extraction, processing, speech, synchronization, and presentation locally whenever possible.

---

## 11. Current Milestone

### Milestone 1: Core Reading Experience

```text
Text
 ↓
Offline Speech
 ↓
Word Timing
 ↓
Audio Playback
 ↓
Word Highlighting
```

Status:

Not started.

The next step is to design the architecture around this core without prematurely designing every future feature.
