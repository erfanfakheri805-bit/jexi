package com.jexi.assistant;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Intent;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * "Hands" of the assistant: system buttons, reading the screen, tapping, typing and scrolling.
 * It only works after the user enables it in Settings > Accessibility.
 */
public class JexiAccessibilityService extends AccessibilityService {

    public static volatile JexiAccessibilityService instance;

    private final List<Rect> lastBounds = new ArrayList<Rect>();

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
    }

    @Override
    public void onInterrupt() {
    }

    @Override
    public boolean onUnbind(Intent intent) {
        instance = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    public boolean global(String name) {
        int action;
        if ("back".equals(name)) {
            action = GLOBAL_ACTION_BACK;
        } else if ("home".equals(name)) {
            action = GLOBAL_ACTION_HOME;
        } else if ("recents".equals(name)) {
            action = GLOBAL_ACTION_RECENTS;
        } else if ("notifications".equals(name)) {
            action = GLOBAL_ACTION_NOTIFICATIONS;
        } else if ("quick_settings".equals(name)) {
            action = GLOBAL_ACTION_QUICK_SETTINGS;
        } else if ("power".equals(name)) {
            action = GLOBAL_ACTION_POWER_DIALOG;
        } else if ("lock".equals(name)) {
            if (Build.VERSION.SDK_INT < 28) return false;
            action = GLOBAL_ACTION_LOCK_SCREEN;
        } else if ("screenshot".equals(name)) {
            if (Build.VERSION.SDK_INT < 28) return false;
            action = GLOBAL_ACTION_TAKE_SCREENSHOT;
        } else {
            return false;
        }
        return performGlobalAction(action);
    }

    /** Returns a JSON string: {"pkg":"...","nodes":[{"i":0,"t":"text","c":1,"e":0,"s":0,"p":0}, ...]} */
    public String readScreen(int max) {
        JSONObject out = new JSONObject();
        JSONArray arr = new JSONArray();
        lastBounds.clear();
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) {
                out.put("pkg", "");
                out.put("nodes", arr);
                return out.toString();
            }
            out.put("pkg", String.valueOf(root.getPackageName()));
            walk(root, arr, max, 0);
            out.put("nodes", arr);
        } catch (Exception e) {
            try {
                out.put("error", String.valueOf(e));
                out.put("nodes", arr);
            } catch (Exception ignore) {
            }
        }
        return out.toString();
    }

    private void walk(AccessibilityNodeInfo n, JSONArray arr, int max, int depth) throws Exception {
        if (n == null || arr.length() >= max || depth > 40) return;
        if (n.isVisibleToUser()) {
            CharSequence tx = n.getText();
            CharSequence ds = n.getContentDescription();
            boolean click = n.isClickable() || n.isLongClickable();
            boolean edit = n.isEditable();
            boolean scroll = n.isScrollable();
            String label = "";
            if (tx != null && tx.length() > 0) {
                label = tx.toString();
            } else if (ds != null && ds.length() > 0) {
                label = ds.toString();
            }
            if (label.length() > 0 || click || edit) {
                Rect r = new Rect();
                n.getBoundsInScreen(r);
                JSONObject o = new JSONObject();
                o.put("i", lastBounds.size());
                o.put("t", label.length() > 80 ? label.substring(0, 80) : label);
                o.put("c", click ? 1 : 0);
                o.put("e", edit ? 1 : 0);
                o.put("s", scroll ? 1 : 0);
                o.put("p", n.isPassword() ? 1 : 0);
                lastBounds.add(r);
                arr.put(o);
            }
        }
        int cc = n.getChildCount();
        for (int k = 0; k < cc; k++) {
            AccessibilityNodeInfo c = n.getChild(k);
            if (c != null) walk(c, arr, max, depth + 1);
        }
    }

    public boolean tapIndex(int index) {
        if (index < 0 || index >= lastBounds.size()) return false;
        Rect r = lastBounds.get(index);
        return tap(r.centerX(), r.centerY());
    }

    public boolean tap(int x, int y) {
        if (Build.VERSION.SDK_INT < 24) return false;
        Path p = new Path();
        p.moveTo(x, y);
        GestureDescription.Builder b = new GestureDescription.Builder();
        b.addStroke(new GestureDescription.StrokeDescription(p, 0, 60));
        return dispatchGesture(b.build(), null, null);
    }

    public boolean swipe(int x1, int y1, int x2, int y2, int durationMs) {
        if (Build.VERSION.SDK_INT < 24) return false;
        Path p = new Path();
        p.moveTo(x1, y1);
        p.lineTo(x2, y2);
        GestureDescription.Builder b = new GestureDescription.Builder();
        b.addStroke(new GestureDescription.StrokeDescription(p, 0, durationMs));
        return dispatchGesture(b.build(), null, null);
    }

    public boolean clickText(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null || text == null) return false;
        List<AccessibilityNodeInfo> found = root.findAccessibilityNodeInfosByText(text);
        if (found == null || found.isEmpty()) return false;
        for (AccessibilityNodeInfo n : found) {
            AccessibilityNodeInfo t = n;
            int guard = 0;
            while (t != null && !t.isClickable() && guard < 8) {
                t = t.getParent();
                guard++;
            }
            if (t != null && t.isClickable()) {
                if (t.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
            }
        }
        Rect r = new Rect();
        found.get(0).getBoundsInScreen(r);
        return tap(r.centerX(), r.centerY());
    }

    public boolean typeText(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (target == null || !target.isEditable()) {
            target = findEditable(root, 0);
        }
        if (target == null || target.isPassword()) return false;
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        return target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
    }

    private AccessibilityNodeInfo findEditable(AccessibilityNodeInfo n, int depth) {
        if (n == null || depth > 40) return null;
        if (n.isEditable() && n.isVisibleToUser() && !n.isPassword()) return n;
        int cc = n.getChildCount();
        for (int k = 0; k < cc; k++) {
            AccessibilityNodeInfo r = findEditable(n.getChild(k), depth + 1);
            if (r != null) return r;
        }
        return null;
    }

    private AccessibilityNodeInfo findScrollable(AccessibilityNodeInfo n, int depth) {
        if (n == null || depth > 40) return null;
        if (n.isScrollable() && n.isVisibleToUser()) return n;
        int cc = n.getChildCount();
        for (int k = 0; k < cc; k++) {
            AccessibilityNodeInfo r = findScrollable(n.getChild(k), depth + 1);
            if (r != null) return r;
        }
        return null;
    }

    public boolean scroll(boolean forward) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        AccessibilityNodeInfo s = findScrollable(root, 0);
        if (s == null) return false;
        return s.performAction(forward ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
    }
}
