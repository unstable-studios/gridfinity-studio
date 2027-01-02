# Using Gridfinity Studio

Plan a space, lay out its baseplates and bins, draw pockets shaped for your tools, check them in 3D, and export them for printing.

## Start a project

The welcome screen shows when the app starts. The app's menus, in the bar at the top of its window, are there once a project is open.

Choose **New project** on the welcome screen, or **File > New project**. Both ask for a name, a base unit and a tolerance, and for the **Space**: the width and depth of what the bins have to fit in, such as a drawer, a shelf or a box. Leave them empty to [set the size later](#fit-baseplates-to-a-space).

With a width and a depth entered, **Fill with a baseplate** is checked, and the line under it says which baseplate fits, and where. That is the baseplate [**Fill space**](#fit-baseplates-to-a-space) adds. Uncheck it to start with the space alone. In a space too small for one cell it is grayed out, and the line says to make the space larger. **Create**, or **Enter** in the name, opens the project with the whole space in view and nothing selected. With only a width or only a depth, **Create** makes nothing, and a note says to enter the other or clear the one you typed.

The base unit can be changed later, in **Edit > Preferences…** (see [Project settings](#project-settings)), only while the project has no bins or baseplates. **Fill with a baseplate** adds one, so set the base unit here.

The welcome screen also has five examples to open and change: **Desk drawer** (a space, the baseplate that fills it and five bins), **Battery tray** (AA and AAA pockets from the [library](#library), each as a [pattern](#pattern-pockets)), **Socket tray** (round pockets in two rows), **Divided tray** (six compartments for small parts) and **Tool tray** (two bins with pockets of different shapes). Once a project has been saved or opened, it is listed above them under **Recent projects**, newest first. With a project open, the same examples are under **File > New from example**. An example opens as a new project with no file: **File > Save** asks where to keep it.

**Open project…** on the welcome screen opens a `.gfstudio` file. With a project open, **File > Open project…** does the same, and **File > Open recent** lists up to ten recent projects. The one you open takes the place of the open project.

Work is saved as a `.gfstudio` file. **File > Save** saves it, and the **Unsaved** mark in the top bar does the same. The mark goes away when **Edit > Undo** brings back what is saved. With unsaved changes, closing the window, starting another project, or opening one or an example asks first: **Save**, **Don’t save** or **Cancel**. A new project with nothing in it yet, not even a space, isn't asked about, though it shows **Unsaved**.

## Tools

In Design the tools are in a rail over the canvas, beside the sidebar, or under the project's name while the sidebar is hidden (see **Hide outline** under [Select and arrange](#select-and-arrange)). **Select** is first, and the rest follows what is selected:

- With nothing selected, the rail has every tool: **Select**, **Baseplate**, **Bin**, **Rectangle**, **Ellipse**, **Polygon** and **Divider**.
- With a bin selected, it has the tools for what goes in that bin: **Rectangle**, **Ellipse**, **Polygon**, **Library** and **Divider**. A hollow bin takes no pockets, so it has **Divider** alone.
- With a pocket selected, it has **Rectangle**, **Ellipse**, **Polygon**, **Library**, **Pattern** and **Group**.
- With a divider selected, it has **Divider**. With a bin and a pocket selected together, or a pocket and a divider, it has **Select** alone.
- While you [work on baseplates](#add-baseplates), it has **Select** and **Baseplate**.

**More**, last in the rail, lists the tools the rail doesn't show, then the commands that can run on what is selected: **Pattern…**, **Unlock pattern**, **Group**, **Ungroup**, **Arrange pockets in rows**, **Join bins** and **Auto-arrange bins…**. The same commands are in the **Edit** and **Arrange** menus. When the rail shows every tool, it has no **More**. A tool another section names can be under **More**, as **Bin** is while a bin is selected. With **Select** chosen, click an empty part of the canvas to select nothing. The rail then has every tool again, except while you work on baseplates.

**Library** shows the [**Library** tab](#library) of the sidebar, **Pattern** is **Edit > Pattern…** and **Group** is **Edit > Group**. A tool that can't be used yet is grayed out. Point at it, press it or move to it with the arrow keys, and it shows what it needs beside it.

The rail changes when the selection does, not when you choose a tool. A tool stays chosen until you use it, or until the rail no longer shows it or shows it grayed out: the tool is then **Select** again. A tool you choose from **More** is not on the rail, so it stays chosen until you use it or until the selection or the rail changes, and **More** is highlighted meanwhile, as a chosen tool is. There are no tools in Print.

## Add bins

Choose **Add** beside **Bins**, in the sidebar's **Outline** tab, set **W** and **D** to the bin's width and depth in grid units, and choose **Add bin**. Or choose the **Bin** tool and drag on the canvas. **Enter** in W or D adds the bin too. **Esc** closes the row; while you are typing a number, the first **Esc** drops what you typed. A size is a whole number of grid units, up to 100 × 100: for any other, a note under the row says why and nothing is added until you press **Enter** or **Add bin** again. The row stays open for the next bin and starts at the size you added last. **Add** shows and hides it. Until you use **Add**, the row is open in a project with no bins; after that it stays as you left it, the next time you open the app too. Bins snap to the grid and can't overlap. A bin you draw, or add from the right-click menu, takes in the loose shapes whose center is inside it, as a drop does.

Select a bin and its properties open at the right of the canvas, to change its width, depth and height, or to turn the stacking lip off. A bin grows to the right and upward. If another bin is in the way, it grows the other way or moves to the nearest place its new size fits, and says so. With no room nearby for the size you ask for, it takes the nearest size there is room for, or stays as it is, and the notice names the bin in the way: a bin dragged wider stops at the widest that fits.

A bin can be up to 100 × 100 units, 1,000 units high. A project saved before there was a limit opens with its larger bins as they are, and a notice says so. They can be made smaller but not larger, and can be moved but not copied. The canvas shows up to 80,000 holes, enough for 20,000 grid squares of bins, or 10,000 with both magnet and screw holes. A bin that would go past that shows none.

The largest bin that can be shown in Print and exported covers 1,024 grid squares, such as 32 × 32 units. A larger one is marked **Too large** in Print. Split it in its properties in Design, or under the printer in Print if it is too big for the bed. Or make it smaller. Uncheck it to export the others.

Turn on **Hollow** for a bin that is only walls and a floor, empty inside. The wall is the standard 0.95 mm and the floor 1 mm. The stacking lip and base stay as they are. Magnet or screw holes deeper than the base keep the 1 mm floor over them. With 6 mm deep screw holes, the floor is 7 mm from the bottom instead of 5.95 mm. A bin 1 unit tall with 6 mm deep screw holes has no room above that floor, so Hollow can't be turned on for it until it is taller. A hollow bin has no pockets. Hollow can't be turned on while the bin has any. A shape drawn, pasted, dropped, moved, turned or resized so its center is in a hollow bin is refused with a notice. A shape drawn only partly over a hollow bin goes in the other bin it covers, or in none. A loose shape already over a hollow bin moves freely. One copied with the hollow bin it lies on is pasted on the copy, still loose. Resizing a hollow bin over loose shapes leaves them out, with a notice. Turn Hollow off to add pockets to it. A hollow bin can have [dividers](#add-dividers) instead; Hollow can't be turned off while it has any.

## Draw pockets

Choose **Rectangle**, **Ellipse** or **Polygon** and draw inside a bin. Each pocket is cut into the bin to its own depth.

- **Shift** draws a square or a circle.
- **Alt** (Option on a Mac) draws from the center.
- **Ctrl** (Command on a Mac) snaps to 1 mm.
- With the **Polygon** tool, click to add points. Click the first point or press **Enter** to finish, and **Esc** to cancel.

Select a pocket to set its depth, top edge, size and position in its properties. A pocket drawn too close to the wall or the stacking lip is marked with a warning. So is one in no bin, as it isn't cut: its outline is a heavy amber dashed line until it is put in a bin.

- **W** and **H** are a rectangle's or an ellipse's width and height in mm, and **Ø** a circle's diameter. With a circle selected together with other shapes, its W and H are its diameter, and changing one makes it an ellipse. They are the pocket's own size, before it is turned: a pocket turned 90° keeps its W and H. A resize keeps the pocket's center in place, so with a corner or side picked as the reference point, its X and Y change with the size.
- **Auto** depth is the most the bin allows, with a 1 mm floor above the base, and follows the bin's height.
- Over a screw hole, clearance included, a pocket on **Auto** stops 1 mm above the hole. With 6 mm deep screw holes, its floor is 7 mm from the bottom instead of 5.95 mm. The same goes for magnet holes deeper than the base. Each copy in a pattern, and each of several pockets that overlap, goes by the holes under itself, so their floors can be at different heights. A note in Print says so. A bin 1 unit tall has no room above 6 mm deep screw holes: the pocket is then only 0.1 mm deep, and a warning says to make the bin taller.
- A depth you set stays when you make the bin lower, and over a hole. If the pocket then leaves too little floor, opens into a hole, or cuts into the base, a warning under the bin's height names it and gives the most the bin has room for. The pocket's own properties show the warning too, and so does **Gridfinity** in **Edit > Preferences…**, where the unit height and the holes are set, for every bin. In a bin under 7 mm high without a lip, a pocket opens at the top only if it has a chamfer or a fillet with room for it, and the bin is at least 6 mm high. A warning that says to make the bin taller means that no depth helps every pocket it names. Print shows the same warning before you export, and checks the copies in patterns too.
- **Top edge** is **Sharp**, a 45° **Chamfer** or a round **Fillet**. Its size, from 0.2 to 10 mm, is how far it reaches out from the pocket and down its walls. It starts where the pocket is cut, clearance included. Several selected pockets can be given the same edge at once.
- An edge that doesn't fit is cut smaller, or left sharp when less than 0.1 mm fits, and a warning in Print gives the size. It leaves at least 0.1 mm of straight wall above the pocket's floor, and above the floor of a shallower pocket it opens into. It leaves 1 mm of floor above a deep hole beside the pocket, or stays clear of the hole in a bin with no room for that. It leaves 0.4 mm of flat top to the next pocket, and on material that the pocket goes around, alone or together with pockets it touches. The tip of a corner, and what sticks out less than about the edge's own width, can still lose its flat top. An edge that can't follow a tight curve or a jagged notch is cut smaller too. The size set is kept, so the edge grows back when there is room. A file edited by hand can set an edge larger than 10 mm. When one takes too long to fit, every top edge in that bin is left sharp, and a warning says so.
- An edge that reaches the stacking lip ends at it. In a bin without a lip it ends 0.95 mm from the outside, except where the pocket itself is open at the side. A warning in Print says so for both.
- The top edge shows in Print and in the exported file. Design draws the pocket without it. The edge is always at the top of the bin, so a pocket inside a shallower one gets none at its own rim.
- **R** rounds a rectangle's corners, from 0 to half its shorter side. The corners are rounded the same way in Print and in the exported file.
- W and H of a polygon or path are those of the box around it, before it is turned. Changing one stretches the shape that way and leaves its center where it is. Each can be up to 5,000 mm.
- **X** and **Y** are in mm from the lower left, Y up: from the canvas origin, or with **Relative to** set to **Bin**, from the bin's lower-left corner.
- The grid of nine points beside X and Y picks which point of the pocket they are: a corner, the middle of a side, or the center. For a turned pocket it is a point of the box around it. Type an X or Y and that point moves there. The choice applies to every pocket until you change it.

## Library

The **Library** tab, beside **Outline** at the top of the sidebar in Design, lists pockets for common items by category, each with its size: AAA, AA, C, D, 18650 and CR2032 batteries, 1/4 in hex bits, SD and microSD cards and USB-A plugs. Click an item to pick it. Under the list are its name, what is known of it, how many to add, and the button that adds them. Select a bin, or a pocket in it, for the pockets to go in: until then the button is grayed out, and **Select a bin.** is above it. Choose **Library** in the tool rail, or right-click a bin and choose **Add pocket from library…**, to go straight to the tab with the keyboard on the picked item.

- One item is always picked: the first, until you pick another. The tab keeps the item and how many to add while you work under **Outline** or go to Print and back.
- From the keyboard, **Left** and **Right** move between the two tabs, and **Tab** goes from them into the list, which is one stop: the picked item. **Up** and **Down** pick the item before and after, **Home** and **End** the first and the last, and typing the start of a name picks the next item that starts with it. **Tab** goes on to the fields under the list.
- In a window too short for the whole list, the list scrolls. The tabs above it and the fields and the button below it stay where they are.
- **One** adds one pocket: in the middle of the bin, or in the first free place if the middle is taken.
- **Grid** adds the columns and rows you set. **Spacing** is the wall left between the cut pockets, 0.95 mm at least.
- **Fill bin** adds as many as fit with **Min. spacing** or more between them, spaced evenly. The bin must have no pockets yet.
- An item is turned a quarter turn when more fit that way, or when it only fits that way.
- The button shows how many pockets it adds. One **Undo** takes them all away.
- Several pockets are a [pattern](#pattern-pockets): change its counts and spacing, or the pocket it repeats, as with any other.
- Pockets stay clear of the walls and the stacking lip, as far as **Arrange** keeps them, and of the pockets already in the bin.
- Every item stands upright: batteries on their flat end, bits and plugs point down, and cards and coin cells on edge.
- **Largest size** is the largest the item's standard or datasheet allows, so any item made to it fits. **Source** links to it. The 18650 size is for bare cells: ones with a protection circuit can be larger.
- **Clearance** is how much larger than that the pocket is cut, on each side: the same 0.25 mm a drawn pocket gets. The tolerance in the project settings is separate: it makes the outside of the bin smaller, not the pockets larger, so nothing is counted twice.
- In a bin too shallow for the full depth, the pocket is cut as deep as leaves a 1 mm floor, also over magnet and screw holes, and a note gives both depths. A bin with room for less than half the depth is refused, and so is a hollow one.

## Import an SVG

Draw an outline in another app, save it as an SVG file, and choose **File > Import SVG…** in Design. Each closed shape in the drawing comes in as a pocket you can move, turn, resize, pattern and set the depth of like any other. They keep their arrangement and are selected, so they move together. With one bin selected the drawing goes in the middle of it, otherwise in the middle of the view. Each shape goes in the bin its center is in. **Edit > Undo** takes the whole import back in one step.

A drawing that takes a moment to read shows a notice with **Cancel**, and you can keep working meanwhile. One that takes longer than 5 seconds is stopped, and the notice says so. A damaged file is refused whole, not read in part.

- The notice gives the drawing's size in mm. If it is not the size you meant, set the units and page size in the drawing app and import it again, or select it and set its W and H. A file with no size of its own is read at 96 units to the inch. One that says it is from Illustrator is read at 72, also when its size is in px, since Illustrator writes points as px. The notice says which.
- Lines and arcs drawn one by one, as CAD programs save them, are joined into outlines where their ends are within 0.05 mm of each other. Where more than two lines meet, each area they enclose is a pocket of its own. A line that is part of no closed outline is left out, and the notice says how far apart the closest ends are when they nearly meet.
- A hole is left standing in the pocket. It can be part of the same path as the outline around it, an unfilled outline inside another unfilled one, or a white shape on a colored one. The notice says how many inner outlines became holes. An outline inside a hole is a pocket again, unless it is white with no line around it, in a white hole. Holes can overlap each other, and a hole in the outline's own path: everything any of them covers is left standing, with any part of that path inside its hole. To cut an inner outline instead of leaving it, take the outline around it out of the drawing, or fill both with the same color.
- A white shape drawn over the edge of a colored one cuts a notch in it. The notice says how many did. A colored shape is left out when a white one covers all of it, unless it has a line around it in a color. So is a white one that a solid color covers; under a tint, a gradient or a clipped color it still cuts. Partly transparent white over a color cuts nothing, and comes in as a shape of its own.
- A white rectangle that covers the whole page, behind everything else, is taken for the background and left out. The notice says so. If it is your part, draw a line around it and import the file again.
- A shape drawn more than once in the same place, to within 0.05 mm, comes in once.
- An outline follows the middle of its line, however thick the line is drawn. A pocket's clearance is added around it.
- A filled shape left open is closed with a straight line.
- Text, images, hidden shapes and links to other files are left out, and the notice lists them. Convert text to paths to bring it in.
- Clips and masks, a transform of the whole drawing, and style rules for anything but one class, id or element are not applied, and the notice lists those too. What a clip or mask covers comes in whole.
- Curves are cut to within 0.005 mm of the drawing.
- A file can be up to 10 MB, with up to 500 shapes and 10,000 points once curves are cut into segments.

## Add dividers

A divider is a straight wall across a hollow bin, from the floor to the top of the bin's walls, below the stacking lip. Make a bin hollow first: with a bin selected, the **Divider** tool is grayed out until that bin is hollow, and otherwise until there is a hollow bin.

Choose **Divider** and drag across a hollow bin, from one end of the divider to the other. It goes in the hollow bin you start in, or in the selected hollow bin if you start outside one.

- Each end snaps to the inside of the walls, and to the ends and middle line of other dividers in the bin, when it is near them. Ends stay inside the walls. An end that stops within 1 mm of the wall it points at is joined to that wall in Print and the exported file, straight across the gap. Design shows the divider as drawn, without the join. A divider that ends on a thinner one stops at its far side.
- **Shift** keeps the divider at a multiple of 45°.
- **Ctrl** (Command on a Mac) snaps the ends to 1 mm.
- **Esc** cancels the divider being drawn.

Drag a divider to move it within its bin; it snaps the same way and stops at the walls. Drag one of the handles on its ends to make it longer or shorter, or the handle off its side to turn it. A divider made longer than the bin is cut back at the walls. To move one to another hollow bin, cut and paste it there, or right-click it and choose **Move to bin**.

Select a divider to set it in its properties:

- **L** is its length in mm, from end to end. Its ends are rounded, and an end against a wall is joined to it.
- **∠** is its angle in degrees, counterclockwise from the X axis, from 0 to 180.
- **T** is its thickness in mm. It starts at the wall's 0.95 mm, and can be from 0.8 mm, the thinnest a printer reliably makes, to 10 mm.
- **X** and **Y** are its position, as for a pocket: with the center picked in the grid of nine points, its center; otherwise that point of the box around it, rounded ends included.

In Print and in the exported file, the dividers are joined to the floor and the walls. Each move, resize, turn, copy, paste and delete is one step for **Edit > Undo**. A bin made smaller cuts its dividers back at its new walls, and removes any left outside them.

## Select and arrange

- Click to select, and drag to move. Where shapes overlap, a click selects the smallest one under the pointer.
- Press **Esc** before letting go to put back the bins, shapes, patterns or baseplates you are moving or resizing. What is selected stays selected. Any other command, such as Copy or Join, puts them back too, and then works from there.
- **Shift+click** adds to the selection.
- The sidebar lists the project as an outline, and lists the same whatever tool is chosen. **Space** has the size of what the project has to fit in, such as a drawer, a shelf or a box. **Baseplates** has a row for each baseplate. Under **Bins**, each bin has a row, and under it a row for each pocket, divider, pattern and group in it. **Not in a bin** lists the pockets in no bin, which aren't cut. A group with a pocket in no bin is listed there too, whole, and the number in the title counts only the pockets in no bin. This is the **Outline** tab, which a project opens on. The [**Library**](#library) tab beside it has pockets to add.
- A row with rows under it starts with a triangle. Click the triangle to hide those rows, and again to show them. That selects nothing, and a click on the rest of the row selects without opening or closing it. A row stays closed until you open it, whatever you select, through **Undo** and **Redo**, and when you save. It opens when you rename something under it, and when a command moves the keyboard to a row under it. A project you open or start has every row open. A closed row is tinted while something under it is selected.
- The rows select too. Click a row to select it alone. **Ctrl+click** (Command+click on a Mac) adds a row to the selection or takes it out, and **Shift+click** selects every row shown from the last one you selected to that one, from **Bins** on into **Not in a bin**, except a row that either of the two is under: two pockets in two bins select the pockets between them and not the second pocket's bin. A bin in between is selected, as a click on it would. If the last row you selected is under a closed row, the closed row is selected in its place. A long name is cut short with "…": point at it to read all of it.
- A baseplate's row or the space's selects it too, and from then on you [work on baseplates](#add-baseplates). A row of a bin, or of anything listed with the bins, goes back to the bins. Baseplates are never selected together with bins or pockets: **Ctrl+click** or **Shift+click** on a row of the other kind selects that row alone. Among the baseplates' rows the two keys work as they do among the bins'. The space is always selected alone.
- When you select on the canvas, or a command such as **Select all**, **Paste** or **Duplicate** selects something, the sidebar scrolls just far enough to show the row: the first one when several are selected, or the closed row it is under. The keyboard stays where it is. While the **Library** tab is chosen it stays chosen, and the row is in view when you go back to **Outline**.
- To give the canvas the sidebar's room, choose **Hide outline**: the « button beside the project's name at the top of the sidebar, or **Edit > Hide outline**. The name stays in the corner with **Show outline**, the » button, beside it, and the tools move under it. **Show outline**, there or in **Edit**, brings the sidebar back as you left it. Nothing on the canvas moves either time. It is the same in Print, where the 3D view moves to the middle of the window. The sidebar stays hidden in every project, and when you start the app again, until you show it. Selecting on the canvas doesn't show it. **Rename** and **Add pocket from library…** do, and choose the tab they work in: the name is typed in a row under **Outline**, and the library is the **Library** tab.
- From the keyboard, **Tab** stops once at each list: at its selected row, or its first. The **Up** and **Down** arrow keys move between the rows that are shown, and **Home** and **End** go to the first and last. **Right** opens a closed row, and on an open one goes to the first row under it. **Left** closes an open row, and on a closed row, or one with nothing under it, goes to the row it is under. **Enter** selects the row alone. The **Space** key adds it to the selection or takes it out, and **Shift+Space** selects every row from the last one you selected. On the **Size** row, **Enter** and the **Space** key both select the space alone. **Delete** then deletes what is selected, and the row in its place takes the keyboard. **Tab** leaves the list. **Enter** or **Esc** ends a rename and leaves the keyboard on the row.
- Drag any selected item to move everything selected. Pockets in a selected bin keep their place in it. If a bin would land on another, or a pocket where it can't go, everything goes back. An item that isn't selected moves on its own, or with its [group](#group-pockets-or-bins).
- **Edit > Select all** and a selection box select the pockets in the bins too: drag any of them to move everything. A click on a bin doesn't select its pockets, so a pocket you then drag moves without the bin.
- The properties of what is selected open at the right of the canvas, and close when nothing is selected. They float over the canvas, which stays where it is. In a short window the fields scroll, and the heading above them and **Delete selected** below them stay in place. The window gets no smaller than 800 by 600.
- To change a number, click it and type, or drag it left or right: press on the number, or on the letter before it, and move. The number follows the pointer, a step for every few pixels. Hold **Shift** for smaller steps where the field has them, or **Ctrl** (Command on a Mac) for larger ones. **Esc** while you drag puts the number back where it was, and the layout with it: a bin that moved to make room for a wider one, or a divider that a smaller bin cut, is as it was. Any other key that gives a command ends the drag where it is, as letting go does. While you type in a number, the **Up** and **Down** arrow keys step it. The mouse wheel never changes a number: over a panel that scrolls, it scrolls the panel. Every number in the panels and the dialogs works this way, except four in **Edit > Preferences…**, under **Gridfinity**: the base unit, the unit height, the tolerance and a new bin's height are typed, or stepped with the arrow keys.
- With several items selected, a field they all have shows their value, or **Mixed** when they differ. Type a value and every one of them takes it; drag a field and each moves by the same amount, as far as its own limit. **Edit > Undo** takes back a typed value in one step for all of them, and a drag in one step too, once you let go.
- A button that can't be used yet is grayed out, and says what it needs. One in a row of icons shows its name and what to change when you point at it, press it or move to it with **Tab**, and **Esc** hides that. A button on a row of its own has a line under it instead, or says it on the button, as **Add a cut to split** does. A button with a keyboard shortcut shows the shortcut the same way.
- Fields only some of the selected items have are shown grayed out, with a note saying which items have them: a bin and a pocket share only their name, and only pockets in a bin have a depth and a top edge. Select only those items to change them.
- When you drop pockets, each one goes to the bin its center is in. Pockets in a [group](#group-pockets-or-bins) share one bin instead. A pattern goes to the bin the middle of all its copies is in, or its first pocket's when no copy is over that bin. A pattern keeps its bin while you change its spacing, counts or pocket size, as long as a copy is over it. Otherwise it goes to another bin that a copy is over, or stays, marked with a warning, when there is none with room for it.
- When you resize a bin, pockets whose center is inside it join it, and its pockets whose center is now outside it leave it, for the bin their center is in if there is one. Pockets in a group share one bin here too. A pattern in the bin also stays while the middle of its copies is inside and a copy is over the bin. If a size set in the properties or the right-click menu doesn't fit where the bin is, the bin moves with its pockets and takes in the pockets at its new spot.
- **Arrange**, in the menu bar and the properties, lines pockets up and spaces them evenly. Two or more selected pockets align to each other, and three or more can be spaced evenly. One pocket can be centered in its bin.
- Select a bin to arrange its pockets: center them together, or space them evenly across the bin. Spacing keeps them clear of the wall and, if the bin has one, the stacking lip, with equal gaps between them and to the margin the walls need.
- **Arrange in rows**, in the Arrange section of a selected bin's properties, or **Arrange > Arrange pockets in rows**, packs its pockets into rows inside that margin, with equal gaps between pockets, between rows and at the ends. Pockets stay at least a wall apart, plus their clearance; when space is tight they keep that gap and the margin takes what is left. With **Allow rotation**, a pocket may turn a quarter turn to fit. Pockets with no room are taken out of the bin and put loose beside it, clear of other bins and their pockets, shapes and pattern copies, and a notice names them. A pocket with a pattern takes its copies with it. **Edit > Undo** puts every pocket back in one step.
- Arrange shortcuts are **Ctrl+Shift** (Command+Shift on a Mac) with an arrow key to align to an edge, **H** or **V** to align centers, and **D** or **E** to distribute horizontally or vertically.
- Select two or more bins and choose **Arrange > Join bins** (**Ctrl+J**, or Command+J on a Mac), **Join bins** in the properties or in the right-click menu to make them one bin. The joined bin covers the box around them, gaps and corners included, and its pockets stay where they are. A loose shape whose center is inside it becomes one of its pockets. It is as tall as the tallest of them. Where they differ in anything else, such as the stacking lip or the name, you choose which to keep. A joined bin with pockets is solid, so Hollow is only offered when it would have none. A joined bin with dividers is hollow. Bins with dividers can't be joined with bins with pockets: remove one or the other first. When every bin is hollow, the joined bin is hollow too, and a loose shape inside it stays loose. A bin in the way that isn't selected stops the join: move it, or select it too. So does a joined bin over the size limit. **Edit > Undo** puts the bins back in one step.
- **Arrange > Auto-arrange bins…** packs bins side by side on the grid, from the lower left of where they are. It packs the selected bins, or every bin when none is selected; other bins stay where they are, and the packed ones go around them. Pack into the smallest area, the print bed chosen in Print, or **Space**, a size you type, which starts at the size of the project's space if it has one. The bed and the space allow for the project's tolerance. With no printer chosen, **Print bed** says to choose one in Print, and **Arrange** packs nothing until you do or pick another area. With **Allow rotation**, a bin may rotate a quarter turn to fit, and its pockets and their patterns rotate with it. Packed bins are kept clear of loose shapes and every copy of one. Bins with no room are left where they are, and a notice names them. **Edit > Undo** puts every bin back in one step.
- A pasted shape goes in the bin its center lands in; a hollow bin refuses it. A loose shape copied with the bin it lies on stays loose on the bin's copy, as it was.
- Right-click a bin or pocket for cut, copy, paste, rename and delete. The menu has more, depending on what is under the pointer:
  - A bin: arrange its pockets, turn its stacking lip on or off, add an empty bin beside it, add a pocket from the library, add or remove a column or a row, make it taller or shorter, or go to Print to export it on its own.
  - Two or more bins: join them into one.
  - Pockets: align and distribute them, set how deep they are cut, move them to another bin that isn't hollow, or take them out of their bin.
  - Dividers: move them to another hollow bin.
  - Shapes in no bin, which the sidebar lists under **Not in a bin**: put them in bins. Shapes share a bin when the boxes around them are less than a grid unit apart, measured across or down, whichever is further. Each bin is the fewest grid units that keeps its shapes clear of the wall, and shapes whose bins would overlap share one bin. A bin that has room where its shapes are stays there and also takes in other loose shapes inside it. A bin that would land on another bin moves, with its shapes, to the nearest place clear of other bins and loose shapes. Shapes that would need a bin over the size limit are left as they are, and a notice says how many.
  - Empty canvas: add a bin there, paste what was copied there, or reset the view.
- Scroll to zoom, and drag with the middle button to pan.

**Edit > Undo** and **Redo** step through every change. **History**, in the corner of the canvas, lists the steps by what they did. Click one to go straight to it; the steps after it stay until you make a new change.

## Pattern pockets

Select a pocket and choose **Pattern** in the tool rail, **Edit > Pattern…**, or **Pattern…** in the right-click menu, to repeat it along X, Y or both. The canvas shows the copies as you set them.

- **Count** is how many copies there are along that axis, the pocket included. A count of 1 makes no copies along it.
- **Spacing** is in mm, to the right along X and up along Y. With **Center to center** it is the distance between the centers of neighboring copies. With **Gap** it is the space between their edges, so 0 puts them edge to edge.
- **List** places the copies one by one instead, for spacing that isn't even. Each copy has a row: with **From source** its distance from the pocket, center to center, and with **Gap** the space between it and the copy before. The first row is the pocket itself and stays at 0. **Add copy** adds a row, ✕ removes one, and **Count** shows how many there are. **Pitch** goes back to even spacing, from the second row. X can use one and Y the other.
- Switching to **List**, or switching what the values measure, keeps the copies where they are. The exception is a list switched to **Gap**: a gap can't be below 0, so a copy that overlaps the one before it, or comes before it, moves to that copy's edge, and the copies after it can move too.
- **Create** adds the pattern, and one **Undo** takes it away. **Cancel** leaves everything as it was. While a note under the fields says the pattern can't be made, **Create** adds nothing and the dialog stays open.
- Click any copy to select the whole pattern. Its name, counts and spacing are under **Pattern properties**, and each change there is one step to undo.
- In the sidebar a pattern has a row under its bin, with its counts, and the pocket it repeats has a row under that. A pattern of a pattern is one row further out. Click a pattern's row to select it, or the pocket's row to select the pocket.
- Double-click to step in: to the pattern it repeats, if it repeats one, and then to the pocket. Change that pocket's size, depth, top edge or name and every copy follows. Where some copies have less room for the edge, only those are cut smaller. Copies that overlap may all be cut smaller alike. **Esc** steps back out one level.
- Pattern a pocket that is already in a pattern, or a pattern itself, and the whole pattern is repeated: a row of 4 patterned 3 times up makes 12 pockets.
- **Arrange** treats a pocket and all its copies as one: centering, spacing and rows go by the box around them. Copies that don't fit inside the bin's walls can't be centered.
- **Move to bin** in the right-click menu puts the middle of all the copies in the middle of the bin. When they don't fit inside the bin's walls, the pocket they repeat stays inside if it fits there, and copies can reach over the walls or outside the bin. With copies on both sides of the pocket, or of the pockets selected together, the pocket itself goes in the middle instead when that keeps more of them wholly inside the walls, or as many and more that cut the bin at all. Items selected together keep their arrangement when the pockets themselves, without their copies, fit in the bin. A pattern in a group goes with the group, by the middle of the whole group, and a group counts with all its copies. **Take out of bin** moves all the copies clear of every bin.
- A pattern that is in no bin, or whose copies reach outside the bin or overlap each other, is marked with a warning. It is kept as it is.
- **Edit > Unlock pattern**, also in the right-click menu, turns the copies into separate pockets in the same places. Each can then be moved, changed or deleted on its own, and the pattern is gone. One **Undo** brings it back. A copy outside the bin that cuts none of it becomes a pocket in no bin, marked with a warning.
- Unlocking a pattern of a pattern leaves a pattern in each place, separate from the others: a row of 4 patterned 3 times up becomes 3 rows of 4. Unlock the outer pattern first, then the ones inside it.
- **Delete** on a pattern removes it together with the pocket it repeats.
- Cut, copy, paste and duplicate take a pattern together with the pocket it repeats, and a bin together with the patterns in it. The copy is a pattern of its own: changing one leaves the other as it was. A pasted pattern goes in the same bin as one dropped there. To copy only the pocket, double-click to step in to it first.
- A pattern holds at most 10,000 copies and nests at most 4 levels deep, and a layout holds at most 50,000 pockets.
- Every copy is cut in Print and in the 3MF and STL exports, nested patterns included. A copy cuts the part of it that is over the bin, even when its center is outside the bin, as the copies drawn there show. A copy wholly outside the bin cuts it only where its clearance or top edge reaches in.
- Bins can't be patterned yet.

## Group pockets or bins

A group keeps pockets, or bins, together while you work. Grouping changes nothing in Print or in the exported files.

Select two or more pockets of one bin, two or more loose ones, or two or more bins, and choose **Edit > Group** (**Ctrl+G**, or Command+G on a Mac), or **Group** in the right-click menu. **Ungroup** (**Ctrl+Shift+G**, or Command+Shift+G) takes the group apart and leaves everything where it is.

- **Click** any item in a group to select all of it. Drag it to move it as one.
- **Double-click** an item to enter the group: from then on a click selects and a drag moves one item at a time. **Esc** goes back to the whole group. Selecting anything outside the group leaves it too.
- The sidebar lists a group with its items under it: a group of pockets under their bin, a group of bins above its bins, and a group with a pocket in no bin under **Not in a bin**. Click the group to select it, or one of its items to change that one on its own. Double-click the group to rename it.
- Pockets turn together, about the middle of the group. A group with a pattern in it can't be turned, and neither can a group of bins.
- **X** and **Y** in the properties of a group of pockets are for the box around it. With **Relative to** set to **Bin**, they keep at least one of its pockets in the bin, as long as a pocket has its center there or a pattern has a copy over the bin.
- **Arrange** treats a group as one item. Rows keep it as it is, also with **Allow rotation**, and **Arrange > Auto-arrange bins…** packs a group of bins as one block. To line up the pockets in a group, double-click one and select the others with **Shift+click**.
- Pockets in a group are never cut in two bins. One that isn't in the group's bin isn't cut: it is marked with a warning, and stays in the group.
- When you drag a whole group without its bin, it goes in the bin its middle is in. **Paste here** works the same way.
- To cut a pocket that is left out, double-click it and drag it into the group's bin. When none of the group is in a bin, drag the whole group to one, or ungroup it, click an empty spot, and drag each pocket.
- **Move to bin** in the right-click menu puts the whole group in the bin you choose. A bin that none of its pockets would be in is grayed out. **Put in a bin** makes a new bin for a group that is in none. **Take out of bin** takes the whole group out.
- Other changes, such as **Align**, **X** and **Y**, paste and duplicate, leave a group in its bin while one of its pockets is still in it. **Center** is grayed out when it would move a cut pocket, or a cut copy of one, outside the bin.
- A group can't hold both pockets and bins, dividers, or other groups. When **Group** is grayed out, it says why. Grouping a group with more items makes one larger group.
- To repeat one pocket of a group, double-click it and choose **Edit > Pattern…**. The pattern takes its place in the group. A whole group can't be patterned.
- Copy, paste and duplicate make a new group. Copies of only some of its items are in no group.
- When you join bins, the groups of pockets in them stay. When you split a bin, each piece keeps its pockets as a group of its own.
- A group with one item left is no longer a group.

## Add baseplates

A baseplate is the grid that bins stand on. Lay it out in Design, then see it in [Print](#print) and [export](#export) it like a bin.

On the canvas you work on baseplates or on bins, one at a time. To work on baseplates, click a baseplate's row or the space's in the sidebar, add a baseplate or set the space's size there, or choose the **Baseplate** tool in the tool rail. From then on bins and pockets are dimmed on the canvas and can't be selected or moved there, and a note at the foot of the canvas says **Esc** goes back to the bins. The sidebar still lists them. To go back, press **Esc**, click the row of a bin or a pocket, or choose a tool that draws a bin or a pocket. Choosing **Select** doesn't go back: it selects, moves and resizes baseplates, as it does bins. Back at the bins, baseplates lie under them and can't be selected on the canvas. A project you open or start begins at its bins.

- Choose **Add** beside **Baseplates**, in the sidebar's **Outline** tab, set **W** and **D** to its width and depth in grid units, and choose **Add baseplate**. Or choose the **Baseplate** tool and drag on the canvas. The row works as the one for [bins](#add-bins) does and keeps a size of its own, and it is closed until you choose **Add**. Either way the new baseplate is selected, with **Select** as the tool, so you can drag it into place. The same goes for **Fill space**, paste and duplicate. Baseplates snap to the grid, and can be up to 100×100.
- The **Baseplate** tool only draws. A drag that starts on a baseplate draws another over it, and a click selects nothing.
- Click a baseplate's row in the sidebar to select it. While you work on baseplates, **Select** also selects one with a click on the canvas. **Shift+click** adds to the selection. A drag from empty canvas selects every baseplate it touches, and with **Shift** adds them.
- With **Select**, drag a baseplate to move it. Its cells snap to the grid, whatever padding it has, and others selected with it keep their distance from it. Drag its handles to resize it. Its properties have its name, width and depth. Press **Esc** before letting go to put it back, with the bins that go along.
- **Move contents with baseplate**, under **In the space** in a baseplate's properties, is one setting for the whole project. It is on in a new project and saved with it. While it is on, moving, cutting, copying or duplicating a baseplate takes the bins on it along, with everything in them. A bin is on the baseplate its center is on; where two overlap, on the one whose center is nearest. Resizing or deleting a baseplate leaves its bins where they are.
- Cut, copy, paste, duplicate, rename and delete work as for bins, from the keyboard, the **Edit** menu and the right-click menu. A copy goes to the right of the other baseplates, and with bins on it to the right of every bin too.
- Bins that go along can't land on other bins. A move that would do that is undone, and **Paste here** isn't available there.
- Baseplates can overlap, but two that do are marked with a warning.

Each change is one step for **Edit > Undo**. A drag on a number is one step once you let go, and none when it ends on the number it began with or **Esc** puts the number back.

### Fit baseplates to a space

The space is what the project has to fit in: a drawer, a shelf or a box. [**New project**](#start-a-project) asks for its width and depth. In a project made without them, choose **Set size** under **Space**, first in the sidebar's **Outline** tab, where it says **No size set**. Either way the space is outlined on the canvas and listed under **Space** as **Size** with its size. After **Set size** it is selected, and from then on you work on baseplates. **Set size** starts the space at 400 × 300 mm: set **W** and **D** in its properties. Click its row to select it again: a click on its outline selects nothing.

The outline stays on the canvas when you go back to the bins, behind them, so you can see what fits in the space while you lay them out. It takes no clicks there either, so it is never in the way of a bin or a pocket.

With the space selected, its properties have:

- **W** and **D**, its inside width and depth.
- **Clearance**, what stays free on every side, 0.5 mm to start with.
- Under **Fill**, **Fill space**, which adds the largest baseplate that fits. **Left**, **Center** or **Right**, and **Front**, **Middle** or **Back**, above it choose where in the space that baseplate goes. **Fill with a baseplate** in **New project** puts its baseplate there too.
- **Delete selected**, which deletes the space and leaves its baseplates. So do **Delete** and the right-click menu of its row. **Space** then says **No size set** again.

With baseplates selected, their properties have the same choices under **In the space**. The alignment and **Pad to space** are unavailable until you set the space's size.

- **Left**, **Center** or **Right**, and **Front**, **Middle** or **Back**, line up the selected baseplates in the space, taken together. With **Move contents with baseplate** on, their bins go along. Choose the same one again after a move to line them up again.
- **Pad to space** adds a solid frame around the selected baseplates, taken together, so they fill the space less its clearance. The alignment decides which sides get it: aligned left, it is all on the right. Set each side yourself under **Padding**.

The alignment is one choice, whichever properties it is made in.

Lining up a baseplate takes the grid along, so bins snap to its cells. Other baseplates and bins stay where they are, and can end up off the grid. Baseplates lined up one at a time can end up out of step this way, and new bins then sit only in the cells of the last one. Drag a baseplate or bin to put it back on the grid. Do it one at a time: several selected keep their distance from each other. Bins that go along keep their place on the baseplate. Drag any that are still off the grid too. Positions are still measured from the same place, marked on the canvas.

A project has one space, saved with it.

### Magnet and screw holes

A baseplate starts as an open grid. Select it and check what it needs under **Features**. The holes need solid plastic under the grid, so the baseplate gets thicker: with the sizes it starts with, by 3.4 mm for magnets, 3.3 mm for mounting screws, 4.8 mm for bin screws, or 7.2 mm for magnets and bin screws together.

- **Magnet holes** are in the four corners of each cell, open at the top, so nothing is between a magnet and the one in the bin, with 1 mm of plastic under each. They start with the project's magnet size.
- **Mounting screw holes** go through the middle of each cell, or of every other one, to screw the baseplate to a drawer or a shelf. They are countersunk and start at the size for M3 screws. For other screws, set **Diameter** and **Head diameter**.
- **Bin screw holes** go through the four corners of each cell, to screw bins down from below. They start at 3.4 mm, for M3 screws. A recess at the bottom takes the whole head of a cap screw, so the baseplate lies flat. It prints without support, best at 0.2 mm layers or thinner. With magnet holes on, a solid magnet blocks the screw in the same corner: use one or the other there, or a magnet with a hole.

Holes that don't fit in a cell, or are too close to other holes, are left out. The properties say which, and so does a warning in Print. Make them smaller to get them back.

## Print

Switch to **Print** to see the bins and baseplates in 3D, with the stacking lip, feet, and magnet and screw holes. A bin on a baseplate sits in it. One that isn't in line with the baseplate's cells rests on top. One across several baseplates stands on the highest. Drag to orbit, scroll to zoom, and drag with the right button to pan.

The sidebar lists each bin and baseplate and says when it is ready. One of more than 1,024 cells is too large to build. Below the list, and in **Export**, a message names the checked ones that are too large or couldn't be built, up to three of each. Thousands of overlapping copies of a pocket can keep a bin from being built. The message then names the pocket: use fewer copies, or space them farther apart. Warnings about pockets that could not be cut, that leave a thin wall, or whose top edge is cut smaller are listed below. So are pockets in no bin, every copy in a pattern counted, and copies that are wholly outside their pattern's bin, as they aren't cut.

### Print plates

Choose **Plates** in the sidebar to see the checked bins and baseplates laid out on your print bed, on as many plates as they need. The sidebar gives the number of plates and lists what is on each. **Layout** goes back to the bins as they are in Design. The plates never change the project.

- Choose a [printer](#print-bed) first. **Plates** is grayed out until you do.
- **Margin** is kept free along each edge of the bed, and **Gap** between two items. Both start at 2 mm, and are kept on this computer, for every project.
- The Bambu Lab P1 and X1 keep 18 × 28 mm free at the front left of the bed. Bins and baseplates stay out of it, with the margin. Each plate is centered, as Bambu Studio centers a file it opens. A bin that fits the bed only off center is on no plate: switch to **Layout** and export it there, with **File per bin** if there are several, then move it in Bambu Studio.
- For a P1 or X1, export plates as 3MF. Each bin and baseplate is an object of its own there. An STL file can't hold separate objects, so Bambu Studio can refuse one with several bins around the free corner.
- Bins and baseplates are turned a quarter turn when that saves a plate, or when they fit no other way, as beside the free corner of a P1 or X1. The list says which are turned.
- A bin too large for a plate is named. If it fits with a smaller margin, **Set margin to…** sets that one. One that fits the bed only at an angle or off center goes on no plate: **Place cuts** there splits it [by hand](#split-a-bin-by-hand). One too big for the bed is named under the printer, with a button to [split it](#print-bed). A baseplate can't be split yet: make it smaller in Design.

## Export

In Print, choose **Export** in the top bar, then **Export 3MF…** or **Export STL…**. While they are grayed out, the line under them says what they wait for. With no bin or baseplate in the project, **Export** says so and has nothing to choose.

**File > Export** works in Design too. From there it goes to Print and saves everything once the model is built. It saves a file per plate if Print last showed **Plates**. Otherwise it saves one file, a file per bin or a file per plate, whichever you last chose in **Export**. In Print it saves what is checked. If something is in the way, **Export** opens and says what. Before the model is built, any of these calls it off: an edit, a change to the project's settings, a change to what is checked or how it is saved, switching between **Layout** and **Plates**, or going back to Design. For a file per plate, so does changing the printer, **Margin** or **Gap**.

With more than one bin or baseplate:

- Uncheck one in the sidebar to leave it out, or click it in the 3D view. In **Layout**, what is left out is shown gray and see-through. In **Plates** it isn't shown: check it in the sidebar to bring it back. Going to Design checks everything again, except when you go there with **Place cuts** in Print.
- Choose **File per bin** to save each bin as its own file in a folder. With baseplates in the project it is **File per item**.
- In one file, bins are in place on their baseplates as in Print, above the print bed. To print them, choose **File per plate** or **File per item**. For a Bambu Lab P1 or X1, choose **File per plate**: only plates are kept out of the corner of the bed that the printer keeps free. A 3MF file with a baseplate has each bin and baseplate as an object of its own.
- Choose **File per plate** to save each [print plate](#print-plates) as its own file in a folder. A bin or baseplate too large for a plate is left out and named.

When there is only one file to save, the app asks for a file name and not a folder.

While **Plates** shows, Export saves a file per plate, with everything where Print shows it.

## Project settings

Tolerance, unit height, and magnet and screw holes are set per project in **Edit > Preferences…**, under **Gridfinity**. With both on, the ceiling between them closes in small steps, so it prints without support, best at 0.2 mm layers or thinner. The base unit can be changed there only while the project has no bins or baseplates. Changing it clears the undo history, so Undo starts again from that point.

**New bins** sets the height and stacking lip a bin starts with. Bins already in the project keep their own.

**Use for new projects** keeps the project's settings as what every new project starts with. Preferences shows the app's settings under **App** and the project's under **This project**.

## Print bed

Choose your printer under **Printer**, at the top of the sidebar in Print. For one that isn't listed, choose **Custom size** and enter the bed's width (**W**) and depth (**D**). Changing **W** or **D** of a listed printer makes it a **Custom size** too. The Bambu Lab P1 and X1 keep a corner of the bed free and the A1 doesn't, so for an A1 choose **Bambu Lab A1** to use its whole bed. A **Custom size** keeps no corner free.

A bin too large for the bed at any angle is outlined in amber on the canvas and marked with ⚠ on its row in the sidebar. On a Bambu Lab P1 or X1, so is a bin that can't stay out of the corner the printer keeps free, such as a 6×6. Print names it under the printer when it is checked for export. It can still be made and exported, but not on a plate.

To print one anyway, click **Split into … pieces that fit** under its name in Print, or select it in Design and click the same button under its settings. The bin is cut along grid lines into the fewest pieces that each fit in the middle of the bed, as even in size as can be. The button isn't there when that would take more than 1,000 pieces, or when the bed is narrower than one grid unit. The pieces sit where the bin was and keep its settings and pockets. A pocket that crosses a cut is cut with it, each part going to its piece, and is open where the pieces meet. Those parts are marked as leaving a thin wall. Put the pieces side by side and the pocket is whole again. If a [screw or magnet hole](#draw-pockets) in one piece makes a pocket on **Auto** shallower, or its top edge smaller, every part is set to that depth or size, so they still line up. A notice says how many pockets are no longer on **Auto**: their depth stays the same when the bin's height changes. To set them back, select them and turn on **Auto** next to **Depth**. A [pattern](#pattern-pockets) whose copies are all in one piece stays a pattern there. One that runs across pieces is unlocked into separate pockets, and a notice names it. For a pattern of a pattern, only the ones that run across pieces are unlocked. A divider that crosses a cut is cut there too, into one divider in each piece. One thicker than the bin's walls that lies along a cut, or close to it, becomes a thicker wall in each piece it shows in; under 0.4 mm of it is left out. A divider that shows in no piece is removed, and so is a part under 2 mm long. A notice says which. **Edit > Undo** puts the bin back in one step.

The bed is kept on this computer, for every project.

## Split a bin by hand

To choose where a bin is cut, select it and click **Place cuts** in its properties. It is there for any bin at least 2 grid units in one direction, with or without a printer set. A bin too large for the bed has it in Print too, which goes to Design for the cuts and comes back once you split, cancel or press **Esc**. Selecting something else ends the cuts too, and you stay in Design. The cuts are drawn on the bin as dashed lines. A bin too large for the bed starts with the cuts **Split into … pieces that fit** would make, if that button is there. Any other starts with one cut across the middle of its longer side. Drag a line to another grid line, or type its place in grid units from the bin's lower-left corner in its properties. **Add vertical cut** cuts the widest column of pieces in two and **Add horizontal cut** the deepest row, and **Remove** takes a cut away. Either is grayed out when no grid line is left for its cuts, and the line under it says to make the bin wider or deeper. A piece still too large for the bed is shaded on the canvas, and its properties say how many there are. Click **Split into … pieces** to cut the bin, or **Cancel** or press **Esc** to leave it as it is. With no cut placed, that button reads **Add a cut to split**. The pieces keep the bin's settings and pockets, as with **Split into … pieces that fit**, and **Edit > Undo** puts the bin back in one step.

## Updates

The app checks for updates when it starts and every hour, and offers to restart when one is ready. **Help > Check for updates** checks at once.
