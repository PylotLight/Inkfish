// Inkfish Mac native file panels — NSOpenPanel / NSSavePanel bridges for the
// L1 workbench's "Open File…", "Save As…" and "Open Folder…" commands. The
// Blood side declares them as `extern service Panels`; the ffi carries only
// u64 lengths and byte buffers, so paths cross as UTF-8 and nothing else.
//
// Panels run modally (runModal) on the main thread, which is the app's UI
// thread; the event loop simply pauses while a panel is up, matching standard
// macOS sheet/panel behaviour.
#import <AppKit/AppKit.h>
#include <string.h>

// Copy `str`'s UTF-8 into `dst` (at most `cap` bytes); return bytes written.
// Mirrors Surffish PageHost.m's fishCopyUTF8 convention.
static uint64_t inkCopyUTF8(NSString *str, uint8_t *dst, uint64_t cap) {
    if (!str.length || !dst || cap == 0) return 0;
    const char *utf8 = str.UTF8String;
    if (!utf8) return 0;
    size_t len = strlen(utf8);
    if (len > (size_t)cap) len = (size_t)cap;
    memcpy(dst, utf8, len);
    return (uint64_t)len;
}

static NSString *inkDirFromBytes(const uint8_t *dir, uint64_t dir_len) {
    if (!dir || dir_len == 0) return nil;
    return [[NSString alloc] initWithBytes:dir length:(NSUInteger)dir_len
                                  encoding:NSUTF8StringEncoding];
}

// Open one existing file. `dir` seeds the initial location ("" = default).
// Returns the chosen file's path, or 0 when cancelled.
uint64_t inkfish_open_file(const uint8_t *dir, uint64_t dir_len, uint8_t *dst, uint64_t cap) {
    if (!dst || cap == 0) return 0;
    @autoreleasepool {
        NSOpenPanel *panel = [NSOpenPanel openPanel];
        panel.title = @"Open File";
        panel.message = @"Open a file in Inkfish";
        panel.canChooseFiles = YES;
        panel.canChooseDirectories = NO;
        panel.allowsMultipleSelection = NO;
        NSString *d = inkDirFromBytes(dir, dir_len);
        if (d.length) panel.directoryURL = [NSURL fileURLWithPath:d];
        if ([panel runModal] != NSModalResponseOK || !panel.URL) return 0;
        return inkCopyUTF8(panel.URL.path ?: @"", dst, cap);
    }
}

// Save As: `name` seeds the default file name ("" = none). Returns the chosen
// path, or 0 when cancelled.
uint64_t inkfish_save_file(const uint8_t *dir, uint64_t dir_len, const uint8_t *name,
                           uint64_t name_len, uint8_t *dst, uint64_t cap) {
    if (!dst || cap == 0) return 0;
    @autoreleasepool {
        NSSavePanel *panel = [NSSavePanel savePanel];
        panel.title = @"Save File";
        panel.message = @"Save in Inkfish";
        NSString *d = inkDirFromBytes(dir, dir_len);
        if (d.length) panel.directoryURL = [NSURL fileURLWithPath:d];
        if (name && name_len) {
            NSString *n = [[NSString alloc] initWithBytes:name length:(NSUInteger)name_len
                                                encoding:NSUTF8StringEncoding];
            if (n.length) panel.nameFieldStringValue = n;
        }
        if ([panel runModal] != NSModalResponseOK || !panel.URL) return 0;
        return inkCopyUTF8(panel.URL.path ?: @"", dst, cap);
    }
}

// Choose a folder (workspace root). Returns the folder path, or 0 cancelled.
uint64_t inkfish_open_folder(const uint8_t *dir, uint64_t dir_len, uint8_t *dst, uint64_t cap) {
    if (!dst || cap == 0) return 0;
    @autoreleasepool {
        NSOpenPanel *panel = [NSOpenPanel openPanel];
        panel.title = @"Open Folder";
        panel.message = @"Choose a workspace folder";
        panel.canChooseFiles = NO;
        panel.canChooseDirectories = YES;
        panel.allowsMultipleSelection = NO;
        panel.prompt = @"Open";
        NSString *d = inkDirFromBytes(dir, dir_len);
        if (d.length) panel.directoryURL = [NSURL fileURLWithPath:d];
        if ([panel runModal] != NSModalResponseOK || !panel.URL) return 0;
        return inkCopyUTF8(panel.URL.path ?: @"", dst, cap);
    }
}
