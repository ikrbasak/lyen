# The history of runs is apart from the store

The `store` has only runs that can go on, so that workers stay fast however long an app has been in use. Pages that show what has happened need the finished ones too, with filters and sums that keys and values cannot give. So they are in an `Archive`, which each database keeps in tables of its own, and which an app only has if it asks for one.

Nothing relies on the history: runs are saved, resumed and repeated from the store alone. So it may be in another database, it may lose entries, and it never fails a run. The runs of the two can differ for a moment.

Traces could have been the source instead. But they go to tools outside of the app, which cannot be asked who may see what, and keep them as they like.
