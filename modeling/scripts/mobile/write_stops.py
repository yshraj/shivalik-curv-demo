"""Write mobile/public/media/tour/stops.json.

Hotspot headings point at things that exist in each rendered scene (doors, lifts, bar),
using the yaw convention of common.py. Run after changing a panorama viewpoint.
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "..", "mobile", "public", "media", "tour", "stops.json")
SIZE = 1536


def stop(sid, name, level, caption, yaw, pitch, hotspots, mx, my, floor, limits=(-75, 80), **extra):
    return dict(id=sid, name=name, level=level, caption=caption, interpretation=True,
                base=f"media/tour/{sid}/", size=SIZE, ext="webp",
                initial=dict(yaw=yaw, pitch=pitch), pitchLimits=list(limits),
                hotspots=[dict(to=t, yaw=y, pitch=p, label=l) for t, y, p, l in hotspots],
                map=dict(x=mx, y=my, floor=floor), **extra)


STOPS = [
    stop("arrival", "Arrival", "Ground", "The drop-off plaza, with the tower turning above the entrance.",
         250, 22, [("lobby", 266, 0, "Enter the lobby")], 0.72, 0.5, 0),
    stop("lobby", "Lobby", "Ground", "A double-height reception with lounges and planting.",
         270, 0, [("terrace", 192, 6, "Lift to the garden"), ("office", 215, -6, "Lift to offices"),
                  ("arrival", 90, -2, "Out to the plaza")], 0.55, 0.5, 0, limits=(-75, 75), entryFov=75),
    stop("terrace", "Atrium garden", "Level 3", "The garden at the foot of the 107 m atrium. Look up.",
         25, 22, [("office", 290, 0, "Lift to offices"), ("lobby", 200, -6, "Down to the lobby")],
         0.48, 0.5, 3, limits=(-75, 88)),
    stop("office", "Office floor", "Level 18", "A column-free floor with the city along the glazing.",
         295, -2, [("rooftop", 80, 0, "Lift to the roof"), ("terrace", 110, -8, "Back to the garden")],
         0.36, 0.45, 18),
    stop("rooftop", "Rooftop terrace", "Top floor", "An open terrace above the city at the end of the day.",
         110, 0, [("office", 315, -10, "Down to offices"), ("arrival", 70, -20, "Back to arrival")],
         0.42, 0.55, 32),
]

with open(OUT, "w") as f:
    json.dump(dict(version=1, stops=STOPS, guided=["arrival", "lobby", "terrace", "office", "rooftop"]), f, indent=1)
print("wrote", os.path.normpath(OUT))
