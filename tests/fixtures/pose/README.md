# Recorded movements

Joint positions read from real videos, used to test the rep counter. There are no pictures in here.

Each picture is a list of 15 joints (nose, mouth, shoulders, elbows, wrists, hips, knees, ankles, each left then right),
three numbers per joint: x and y in thousandths of the picture height, and how visible the joint is in percent. Pictures
are 100 ms apart. They were made with MediaPipe Pose Landmarker (lite). "True count" was counted by eye.

| File | True count | Source on Wikimedia Commons |
| --- | --- | --- |
| `squat-side` | 6 squats, and bending for a weight before and after | "Kettlebell Racked Squats (side view)" by Taco fleur, CC BY-SA 4.0 |
| `squat-back` | 2 squats | "Squat - exercise demonstration video" by FitnessScape, CC BY 3.0 |
| `squat-front` | 7 deep knee bends, an 8th unfinished | "Kettlebell Racked Deadlifts" by Taco fleur, CC BY-SA 4.0 |
| `squat-half` | half squats only | "Muscle Strengthening at Home - Half squat" by the CDC, public domain |
| `deadlift` | 0 squats | "Deadlift - exercise demonstration video" by FitnessScape, CC BY 3.0 |
| `pullup-back` | 1 pull-up from a full hang, after one that starts halfway | "Pull-ups - exercise demonstration video" by FitnessScape, CC BY 3.0 |
| `pullup-static` | 2 pull-ups, after swinging, holding and a change of camera | "Get Fit: Proper Pull-Up Technique", US Marine Corps, public domain |
| `hand-raised` | walks in, then one hand goes up | "One-arm pull-up - Solodkyi Serhii 3194821" by Fenix1000, CC BY-SA 4.0 |

`squat-front` was not used to build the counter. It found one mistake: feet that moved just before a squat.
