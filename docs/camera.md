# The rep counter

Promise squats or pull-ups, and your phone can count them. Try it at `/count`; it needs no promise and no database.

## What it proves, and what it does not

A count is **evidence for your judges. It never decides about the stake.** The friends still vote, and the page reminds
them why. Somebody who wants to cheat can:

- hold the phone in front of an old video, or a video of somebody else,
- let another person do the work,
- change the app in their own browser and send any number. The server only refuses numbers that nobody can do, such as 100
  squats in 20 seconds.

We know of no way to rule these out on an ordinary phone, so no part of StakeIt pays out because of a count. Clips and
pictures make cheating harder, because your friends know you, your home and your clothes.

## What stays on the phone

The phone finds the joints by itself, with [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker).
There is no microphone and no server involved. After the set you choose what to send:

| Choice | What leaves the phone |
| --- | --- |
| Only the number (chosen at first) | The count and the time |
| A few pictures | Also one image with up to six small pictures |
| A clip | Also a small video without sound, up to 4 MB |

What you send goes to a private folder. The promise page shows it to anyone who has the link.

Two things keep the rest from leaking:

- The model and the library are served by your own StakeIt site. Versions 1.0 and up of the library report usage to
  Google, so we use 0.10.35, the last one that does not. **Please don't update it without checking this.**
- The browser blocks requests from the camera pages to any other site (see `next.config.mjs`). Tests check both.

## What counts

The counter compares heights rather than joint angles, because angles look different from every side.

- **Squat:** from standing, the hips come down almost to the height of the knees, and up again. Your shoulders have to
  come down too, and your feet have to stay where they are.
- **Pull-up:** from a hang with straight arms and both hands on the bar and in the picture, until the mouth is above the wrists. The next one
  only counts after your arms are straight again. The hands have to stay where they are, so lowering your arms while
  standing does not count.

Half repetitions do not count, and it tells you what to change.

## How well it counts

These are real videos from Wikimedia Commons, with a camera that stands still. Joints from most of them are in
[`tests/fixtures/pose`](../tests/fixtures/pose), and the unit tests repeat them mirrored, smaller, with shaky joints and with
missing pictures.

| Video | True count | Counted |
| --- | --- | --- |
| Squats from the side, with a weight picked up before and after | 6 | 6 |
| Squats from the front at an angle | 2 | 2 |
| Squats from behind | 2 | 2 |
| Deep knee bends from the front (not used to build the counter) | 7 | 7 |
| Pull-ups from behind | 1 | 1 |
| Pull-ups with the hands at the edge of the picture | 2 | 2 |
| Half squats | 0 | 0 |
| Deadlifts, push-ups and swinging on a bar | 0 | 0 |

That is a small sample. Expect mistakes with loose clothes, bad light, several people in the picture, or a camera that
moves. One-arm pull-ups are not counted. Sitting down on a low chair and standing up does count as a squat.

## Try it on a phone

Browsers only give a page the camera on `https`, or on `localhost`. With an Android phone on a cable, `adb reverse
tcp:3000 tcp:3000` makes the demo on your computer appear as `localhost:3000` on the phone.
