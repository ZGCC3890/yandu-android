package online.zgcc.yandu;

import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.format.Formatter;
import android.view.Gravity;
import android.view.Window;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

final class UpdatePanel extends Dialog {
    private static final int INK=0xff16181e, MUTED=0xff666b77, BLUE=0xff174bff, LINE=0xffdce0e8;
    private final LinearLayout content, actions;
    private final TextView detail;
    private TextView percent, transferred;
    private ProgressBar bar;

    UpdatePanel(Reader owner,String title,String description){
        super(owner);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        content=new LinearLayout(owner);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(24),dp(22),dp(24),dp(20));
        content.addView(label(title,22,INK,true));
        detail=label(description,15,MUTED,false);
        LinearLayout.LayoutParams detailLayout=new LinearLayout.LayoutParams(-1,-2);
        detailLayout.topMargin=dp(10);
        content.addView(detail,detailLayout);
        actions=new LinearLayout(owner);
        actions.setGravity(Gravity.END|Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams actionLayout=new LinearLayout.LayoutParams(-1,-2);
        actionLayout.topMargin=dp(20);
        content.addView(actions,actionLayout);
        ScrollView scroll=new ScrollView(owner);
        scroll.addView(content);scroll.setBackground(box(Color.WHITE,8,true));
        setContentView(scroll);
        Window window=getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.setDimAmount(.35f);
        window.setWindowAnimations(android.R.style.Animation_Dialog);
        int width=owner.getResources().getDisplayMetrics().widthPixels;
        window.setLayout(Math.min(dp(440),width-dp(32)), -2);
    }

    private int dp(int value){return Math.round(value*getContext().getResources().getDisplayMetrics().density);}
    private GradientDrawable box(int color,int radius,boolean border){
        GradientDrawable shape=new GradientDrawable();
        shape.setColor(color);shape.setCornerRadius(dp(radius));
        if(border)shape.setStroke(dp(1),LINE);
        return shape;
    }
    private TextView label(String value,int size,int color,boolean bold){
        TextView text=new TextView(getContext());
        text.setText(value);text.setTextSize(size);text.setTextColor(color);
        if(bold)text.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        return text;
    }
    UpdatePanel action(String title,boolean primary,Runnable onClick){
        Button button=new Button(getContext());
        button.setText(title);button.setTextSize(14);button.setAllCaps(false);
        button.setTextColor(primary?Color.WHITE:INK);button.setMinHeight(dp(44));button.setMinWidth(dp(76));
        button.setPadding(dp(16),0,dp(16),0);
        button.setStateListAnimator(null);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(primary?0x33ffffff:0x18174bff),
                box(primary?BLUE:Color.WHITE,5,!primary),null));
        LinearLayout.LayoutParams layout=new LinearLayout.LayoutParams(-2,-2);
        if(actions.getChildCount()>0)layout.leftMargin=dp(8);
        actions.addView(button,layout);
        button.setOnClickListener(v->{dismiss();if(onClick!=null)onClick.run();});
        return this;
    }
    void progress(long bytes,long size,boolean verifying){
        if(bar==null){
            LinearLayout line=new LinearLayout(getContext());
            line.setGravity(Gravity.CENTER_VERTICAL);
            percent=label("",23,BLUE,true);percent.setTypeface(Typeface.MONOSPACE,Typeface.BOLD);
            transferred=label("",13,MUTED,false);transferred.setGravity(Gravity.END);
            line.addView(percent,new LinearLayout.LayoutParams(0,-2,1));
            line.addView(transferred);
            LinearLayout.LayoutParams lineLayout=new LinearLayout.LayoutParams(-1,-2);
            lineLayout.topMargin=dp(16);
            content.addView(line,content.indexOfChild(actions),lineLayout);
            bar=new ProgressBar(getContext(),null,android.R.attr.progressBarStyleHorizontal);
            LayerDrawable layers=new LayerDrawable(new Drawable[]{box(0xffe6ebf5,4,false),
                    new ClipDrawable(box(BLUE,4,false),Gravity.LEFT,ClipDrawable.HORIZONTAL)});
            layers.setId(0,android.R.id.background);layers.setId(1,android.R.id.progress);
            bar.setProgressDrawable(layers);bar.setProgressTintList(null);bar.setMax(100);
            LinearLayout.LayoutParams track=new LinearLayout.LayoutParams(-1,dp(7));
            track.topMargin=dp(7);content.addView(bar,content.indexOfChild(actions),track);
        }
        int value=(int)Math.max(0,Math.min(100,100d*bytes/Math.max(1,size)));
        percent.setText(value+"%");bar.setProgress(value,true);
        transferred.setText(Formatter.formatShortFileSize(getContext(),Math.max(0,bytes))+" / "+Formatter.formatShortFileSize(getContext(),size));
        if(verifying)detail.setText("正在校验安装包和应用签名…");
        bar.setContentDescription("下载进度 "+value+"%");
    }
}
