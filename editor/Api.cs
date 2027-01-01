// What the page (web/editor.js) calls. One stage is open at a time; it lives
// here, in FSALib's own classes, and the page asks for what it shows. Numbers
// cross as flat arrays: an actor is {id, layer, x, y, variable}, its id the
// four letters in file order with the first in the low byte.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.JavaScript;
using System.Text.Json;
using AuroraLib.Core.Format.Identifier;
using AuroraLib.Pixel.Image;
using Color = AuroraLib.Pixel.PixelFormats.RGBA<byte>;
using FSALib;
using FSALib.AssetDefinitions;
using FSALib.Rendering;
using FSALib.Structs;

namespace FsaEditor;

public static class Program
{
    public static void Main() { }
}

public static partial class Api
{
    const int RoomPixels = Layer.DIMENSION * 16;

    static StageRenderer<Color> renderer;
    static Stage stage;
    static readonly MemoryImage<Color> roomImage = new(RoomPixels, RoomPixels);

    /// <summary>The library's definitions (names, actor fields, tile properties):
    /// one JSON object {"actors/DOOR.json": {...}, ...}. Call it first.</summary>
    [JSExport]
    public static int LoadDefinitions(byte[] bundle)
    {
        using var doc = JsonDocument.Parse(bundle);
        foreach (var file in doc.RootElement.EnumerateObject())
        {
            string path = Path.Combine("assets", file.Name);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllText(path, file.Value.GetRawText());
        }
        try
        {
            return Assets.Actors.Count;
        }
        catch (TypeInitializationException e)
        {
            throw e.InnerException ?? e;
        }
    }

    /// <summary>The disc's GC4Sword_usa/data.arc: tilesets, sprites, overlays.</summary>
    [JSExport]
    public static void LoadGraphics(byte[] dataArc)
    {
        var next = new StageRenderer<Color>(new Rarc(new MemoryStream(dataArc)));
        renderer?.Dispose();
        renderer = next;
        if (stage != null) renderer.CurrentStage = stage;
    }

    [JSExport]
    public static void OpenStage(byte[] arc)
    {
        var next = new Stage(new Rarc(new MemoryStream(arc)));
        stage?.Dispose();
        stage = next;
        renderer.CurrentStage = stage;
    }

    [JSExport]
    public static byte[] SaveStage()
    {
        using var file = new MemoryStream();
        stage.WriteToStream(file);
        return file.ToArray();
    }

    /// <summary>{map number, 1 for a Shadow Battle map, columns, rows}</summary>
    [JSExport]
    public static int[] StageInfo()
        => [stage.Index, stage.Map.IsShadowBattle ? 1 : 0, stage.Map.XDimension, stage.Map.YDimension];

    /// <summary>The stage as it stands, for a test in the browser game: as map number
    /// `index`, with the players starting in cell x, y of the map used (`single`).
    /// That cell shows `room`, and `actors` (when given) are that room's. The open
    /// stage does not change.</summary>
    [JSExport]
    public static byte[] PlayCopy(int index, bool single, int x, int y, int room, double[] actors)
    {
        using var copy = new Stage(new Rarc(new MemoryStream(SaveStage())));
        if (!copy.Map.IsShadowBattle)
        {
            // One player alone reads the single-player map.
            var map = copy.MapSingleplayer;
            if (!single)
            {
                for (int i = 0; i < map.XDimension * map.YDimension; i++)
                    map[i % map.XDimension, i / map.XDimension] = copy.Map[i % map.XDimension, i / map.XDimension];
                CopyProperties(copy.Map.GetRoomProperties(0), map.GetRoomProperties(0));
            }
            map[x, y] = room;
            map.StartX = x;
            map.StartY = y;
            if (actors.Length > 0) Fill(copy.Rooms[room].Actors, actors);
            copy.Index = index;
        }
        using var file = new MemoryStream();
        copy.WriteToStream(file);
        return file.ToArray();
    }

    static void CopyProperties(MapProperties from, MapProperties to)
    {
        to.BackgroundMusicId = from.BackgroundMusicId;
        to.ShowE3Banner = from.ShowE3Banner;
        to.TileSheetId = from.TileSheetId;
        to.NPCSheetID = from.NPCSheetID;
        to.OverlayTextureId = from.OverlayTextureId;
        to.Unknown = from.Unknown;
        to.DisallowTingle = from.DisallowTingle;
    }

    // --- the map: which room is in which cell, and the map's properties

    static MapLayout Map(bool single) => single && stage.MapSingleplayer != null ? stage.MapSingleplayer : stage.Map;

    [JSExport]
    public static int[] GetCells(bool single)
    {
        var map = Map(single);
        var cells = new int[map.XDimension * map.YDimension];
        for (int i = 0; i < cells.Length; i++) cells[i] = map[i % map.XDimension, i / map.XDimension];
        return cells;
    }

    [JSExport]
    public static void SetCell(bool single, int x, int y, int room) => Map(single)[x, y] = room;

    /// <summary>{start x, start y, music, E3 banner, tileset, sprite sheet, overlay,
    /// unknown, no Tingle}; a Shadow Battle map has a set per room.</summary>
    [JSExport]
    public static int[] GetProperties(bool single, int room)
    {
        var map = Map(single);
        var p = map.GetRoomProperties(room);
        return [map.StartX, map.StartY, p.BackgroundMusicId, p.ShowE3Banner, p.TileSheetId,
                p.NPCSheetID, p.OverlayTextureId, p.Unknown, p.DisallowTingle];
    }

    [JSExport]
    public static void SetProperties(bool single, int room, int[] v)
    {
        var map = Map(single);
        var p = map.GetRoomProperties(room);
        map.StartX = v[0];
        map.StartY = v[1];
        p.BackgroundMusicId = v[2];
        p.ShowE3Banner = v[3];
        p.TileSheetId = v[4];
        p.NPCSheetID = v[5];
        p.OverlayTextureId = v[6];
        p.Unknown = v[7];
        p.DisallowTingle = v[8];
    }

    // --- rooms

    [JSExport]
    public static int[] GetRooms()
    {
        var rooms = new List<int>();
        for (int i = 0; i < stage.Rooms.Length; i++)
            if (stage.Rooms[i] != null) rooms.Add(i);
        return rooms.ToArray();
    }

    [JSExport]
    public static void AddRoom(int room) => stage.Rooms[room] = new Room();

    [JSExport]
    public static void RemoveRoom(int room) => stage.Rooms[room] = null;

    /// <summary>layer 0-7: the ground of screens 0-7; 8-15: what covers the player there.</summary>
    [JSExport]
    public static int[] GetTiles(int room, int layer)
    {
        var tiles = stage.Rooms[room].Layers[layer].Tiles;
        var copy = new int[tiles.Length];
        for (int i = 0; i < copy.Length; i++) copy[i] = tiles[i];
        return copy;
    }

    [JSExport]
    public static void SetTiles(int room, int layer, int[] tiles)
    {
        var copy = new ushort[tiles.Length];
        for (int i = 0; i < copy.Length; i++) copy[i] = (ushort)tiles[i];
        stage.Rooms[room].Layers[layer].SetTiles(copy, 0);
    }

    [JSExport]
    public static double[] GetActors(int room)
    {
        var actors = stage.Rooms[room].Actors;
        var flat = new double[actors.Count * 5];
        for (int i = 0; i < actors.Count; i++)
        {
            var a = actors[i];
            flat[i * 5] = MemoryMarshal.Cast<Identifier32, uint>(MemoryMarshal.CreateReadOnlySpan(ref a.ID, 1))[0];
            flat[i * 5 + 1] = a.Layer;
            flat[i * 5 + 2] = a.XCoord;
            flat[i * 5 + 3] = a.YCoord;
            flat[i * 5 + 4] = a.Variable;
        }
        return flat;
    }

    static Actor MakeActor(ReadOnlySpan<double> v)
        => new(new Identifier32((uint)v[0]), (byte)v[1], (byte)v[2], (byte)v[3], (uint)v[4]);

    [JSExport]
    public static void SetActors(int room, double[] flat) => Fill(stage.Rooms[room].Actors, flat);

    static void Fill(ActorList actors, double[] flat)
    {
        actors.Clear();
        for (int i = 0; i < flat.Length; i += 5) actors.Add(MakeActor(flat.AsSpan(i, 5)));
    }

    // --- pictures, as RGBA rows

    static byte[] Pixels(MemoryImage<Color> image)
    {
        var bytes = new byte[image.Width * image.Height * 4];
        for (int y = 0; y < image.Height; y++)
            MemoryMarshal.AsBytes(image.GetRow(y)[..image.Width]).CopyTo(bytes.AsSpan(y * image.Width * 4));
        return bytes;
    }

    /// <summary>512x512. options: FSALib.Rendering.RenderOptions; interaction: InteractionFlags.</summary>
    [JSExport]
    public static byte[] RenderRoom(int room, int screen, int options, int interaction)
    {
        roomImage.Clear();
        renderer.Draw(roomImage, room, (byte)screen, default, (RenderOptions)options, (InteractionFlags)interaction);
        return Pixels(roomImage);
    }

    /// <summary>The 1024 tiles of the room's tileset, 16 to a row: 256x1024.</summary>
    [JSExport]
    public static byte[] RenderTileset(int room, bool gba)
    {
        renderer.Draw(roomImage, room, 0, default, RenderOptions.Nothing);
        using var image = new MemoryImage<Color>(256, 1024, 0, true);
        (gba ? renderer.tilesetRendererGBA : renderer.tilesetRendererTV).Draw(image);
        return Pixels(image);
    }

    /// <summary>One actor in the middle of a size x size picture.</summary>
    [JSExport]
    public static byte[] RenderActor(double[] actor, int size)
    {
        using var image = new MemoryImage<Color>(size, size, 0, true);
        var a = MakeActor(actor);
        renderer.Draw(image, a, new System.Drawing.Point(size / 2 - a.XCoord * 8, size / 2 - a.YCoord * 8));
        return Pixels(image);
    }
}
